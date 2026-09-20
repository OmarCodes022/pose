"""Pure decision tests - no Postgres, no boto3. The DB-backed end-to-end
path (real read + UPDATE) lives in test_handler.py and skips without
TEST_DATABASE_URL, per repo convention.
"""
import pytest

from worker_supervisor.supervisor import (
    CRASH_LOOP_WINDOW_SECONDS,
    HEARTBEAT_STALE_SECONDS,
    RELAUNCH,
    SKIP_CRASH_LOOP,
    SKIP_DELIBERATE,
    SKIP_NO_SESSION,
    SKIP_NOT_RELAUNCHABLE,
    SKIP_SUPERSEDED,
    SessionState,
    evaluate_relaunch,
    extract_tenant_id,
    is_stale,
    process_stop_event,
    should_relaunch,
)

CURRENT_ARN = "arn:aws:ecs:eu-west-1:123456789012:task/rdv-workers-dev/current"
TENANT = "11111111-1111-1111-1111-111111111111"


def _event(stop_code="EssentialContainerExited", task_arn=CURRENT_ARN, tenant_id=TENANT, overrides=None):
    """A realistic ECS Task State Change (STOPPED) event for the worker."""
    if overrides is None:
        overrides = {
            "containerOverrides": [
                {"name": "baileys-worker", "environment": [{"name": "TENANT_ID", "value": tenant_id}]}
            ]
        }
    return {
        "detail-type": "ECS Task State Change",
        "source": "aws.ecs",
        "region": "eu-west-1",
        "detail": {
            "clusterArn": "arn:aws:ecs:eu-west-1:123456789012:cluster/rdv-workers-dev",
            "taskArn": task_arn,
            "lastStatus": "STOPPED",
            "stopCode": stop_code,
            "group": "family:rdv-baileys-worker-dev",
            "overrides": overrides,
        },
    }


# --- should_relaunch: one assertion per stopCode -----------------------

@pytest.mark.parametrize(
    "stop_code",
    [
        "EssentialContainerExited",
        "TaskFailedToStart",
        "OutOfMemory",
        "SpotInterruption",
        "TerminationNotice",  # host reclaim
        "SomeFutureUnknownCode",
        None,  # missing stopCode -> treat as unexpected
    ],
)
def test_should_relaunch_true_for_unexpected_deaths(stop_code):
    assert should_relaunch(stop_code) is True


@pytest.mark.parametrize("stop_code", ["UserInitiated", "ServiceSchedulerInitiated"])
def test_should_relaunch_false_for_deliberate_stops(stop_code):
    assert should_relaunch(stop_code) is False


# --- extract_tenant_id -------------------------------------------------

def test_extract_tenant_id_from_realistic_event():
    assert extract_tenant_id(_event()["detail"]) == TENANT


def test_extract_tenant_id_none_when_no_overrides():
    assert extract_tenant_id({"taskArn": CURRENT_ARN}) is None


def test_extract_tenant_id_none_when_override_lacks_tenant():
    detail = _event(overrides={"containerOverrides": [{"name": "baileys-worker", "environment": [{"name": "OTHER", "value": "x"}]}]})["detail"]
    assert extract_tenant_id(detail) is None


# --- evaluate_relaunch guard matrix ------------------------------------

def _session(worker_task_id=CURRENT_ARN, status="linked", seconds_since_launch=3600.0):
    return SessionState(worker_task_id=worker_task_id, status=status, seconds_since_launch=seconds_since_launch)


def test_relaunch_when_linked_current_task_and_old_launch():
    assert evaluate_relaunch("EssentialContainerExited", CURRENT_ARN, _session()) == RELAUNCH


def test_relaunch_also_for_connecting_status():
    assert evaluate_relaunch("OutOfMemory", CURRENT_ARN, _session(status="connecting")) == RELAUNCH


def test_relaunch_when_launch_never_stamped():
    # seconds_since_launch None (link_launched_at NULL) must not trip the
    # crash-loop guard.
    assert evaluate_relaunch("EssentialContainerExited", CURRENT_ARN, _session(seconds_since_launch=None)) == RELAUNCH


def test_skip_deliberate_stop():
    assert evaluate_relaunch("UserInitiated", CURRENT_ARN, _session()) == SKIP_DELIBERATE


def test_skip_when_no_session_row():
    assert evaluate_relaunch("EssentialContainerExited", CURRENT_ARN, None) == SKIP_NO_SESSION


@pytest.mark.parametrize("status", ["disconnected", "banned", None])
def test_skip_when_status_not_relaunchable(status):
    assert evaluate_relaunch("EssentialContainerExited", CURRENT_ARN, _session(status=status)) == SKIP_NOT_RELAUNCHABLE


def test_skip_superseded_when_recorded_task_differs():
    # The recorded worker is a newer ARN: the stopped one was already
    # replaced, so relaunching would duplicate a live worker.
    assert (
        evaluate_relaunch("EssentialContainerExited", "arn:.../old", _session(worker_task_id=CURRENT_ARN))
        == SKIP_SUPERSEDED
    )


def test_skip_crash_loop_when_launched_recently():
    recent = CRASH_LOOP_WINDOW_SECONDS - 1
    assert evaluate_relaunch("EssentialContainerExited", CURRENT_ARN, _session(seconds_since_launch=recent)) == SKIP_CRASH_LOOP


def test_relaunch_right_at_the_crash_loop_boundary():
    # Exactly the window is no longer "within the last ~90s".
    at_window = float(CRASH_LOOP_WINDOW_SECONDS)
    assert evaluate_relaunch("EssentialContainerExited", CURRENT_ARN, _session(seconds_since_launch=at_window)) == RELAUNCH


# --- process_stop_event short-circuits (no DB / no relaunch touched) ----

def _explode(_tenant_id):  # a relauncher that must never be called
    raise AssertionError("relaunch must not be called")


def test_process_ignores_event_with_no_tenant_id():
    event = _event(overrides={"containerOverrides": []})
    # conn is never touched when there is no tenant id.
    result = process_stop_event(conn=None, event=event, relaunch=_explode)
    assert result["action"] == "ignored"
    assert result["reason"] == "no_tenant_id"


def test_process_skips_deliberate_stop_without_db():
    # UserInitiated short-circuits before any DB read, so conn=None is safe.
    result = process_stop_event(conn=None, event=_event(stop_code="UserInitiated"), relaunch=_explode)
    assert result["action"] == "skipped"
    assert result["reason"] == SKIP_DELIBERATE
    assert result["tenant_id"] == TENANT


# --- Liveness sweep: the wedged-worker case -------------------------------
# A task that HANGS never emits an ECS STOPPED event, so the stop-event path
# above can never see it. These cover the heartbeat staleness decision that
# catches it instead.

def test_fresh_heartbeat_is_not_stale():
    assert is_stale(seconds_since_seen=10.0, seconds_since_launch=99999.0) is False


def test_heartbeat_just_under_threshold_is_not_stale():
    assert is_stale(HEARTBEAT_STALE_SECONDS - 1, 99999.0) is False


def test_heartbeat_past_threshold_is_stale():
    assert is_stale(HEARTBEAT_STALE_SECONDS + 1, 99999.0) is True


def test_long_silence_is_stale():
    # The observed dev outage: three days with the task still RUNNING.
    assert is_stale(3 * 24 * 3600.0, 99999.0) is True


def test_never_stamped_heartbeat_is_stale_once_grace_passed():
    assert is_stale(None, 99999.0) is True


def test_recent_launch_is_never_stale():
    # A worker still booting, or one on an image predating heartbeats whose
    # first beat has not landed, must not be killed out from under itself.
    assert is_stale(None, 5.0) is False
    assert is_stale(99999.0, 5.0) is False
