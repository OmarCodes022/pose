from ops.dlq_replay import cancel_replay, main, queue_arn, replay_status, start_replay


class FakeSqs:
    def __init__(self):
        self.calls = []
        self.start_response = {"TaskHandle": "task-handle-1"}
        self.list_response = {"Results": []}
        self.queue_attributes_response = {"Attributes": {"QueueArn": "arn:aws:sqs:eu-west-3:111111111111:rdv-inbound-dlq-test"}}

    def get_queue_attributes(self, **kwargs):
        self.calls.append(("get_queue_attributes", kwargs))
        return self.queue_attributes_response

    def start_message_move_task(self, **kwargs):
        self.calls.append(("start_message_move_task", kwargs))
        return self.start_response

    def list_message_move_tasks(self, **kwargs):
        self.calls.append(("list_message_move_tasks", kwargs))
        return self.list_response

    def cancel_message_move_task(self, **kwargs):
        self.calls.append(("cancel_message_move_task", kwargs))
        return {}


def test_queue_arn_reads_the_queue_attribute(capsys):
    sqs = FakeSqs()
    arn = queue_arn(sqs, "https://sqs.eu-west-3.amazonaws.com/111111111111/rdv-inbound-dlq-test")
    assert arn == "arn:aws:sqs:eu-west-3:111111111111:rdv-inbound-dlq-test"


def test_start_replay_calls_start_message_move_task_with_the_source_arn():
    sqs = FakeSqs()
    task_handle = start_replay(sqs, "arn:aws:sqs:eu-west-3:111111111111:rdv-inbound-dlq-test")

    assert task_handle == "task-handle-1"
    assert sqs.calls == [("start_message_move_task", {"SourceArn": "arn:aws:sqs:eu-west-3:111111111111:rdv-inbound-dlq-test"})]


def test_start_replay_includes_a_destination_arn_when_given():
    sqs = FakeSqs()
    start_replay(sqs, "arn:dlq", destination_arn="arn:destination")

    assert sqs.calls == [("start_message_move_task", {"SourceArn": "arn:dlq", "DestinationArn": "arn:destination"})]


def test_replay_status_returns_the_results_list():
    sqs = FakeSqs()
    sqs.list_response = {"Results": [{"TaskHandle": "task-handle-1", "Status": "RUNNING"}]}

    results = replay_status(sqs, "arn:dlq")

    assert results == [{"TaskHandle": "task-handle-1", "Status": "RUNNING"}]
    assert sqs.calls == [("list_message_move_tasks", {"SourceArn": "arn:dlq"})]


def test_replay_status_defaults_to_an_empty_list():
    sqs = FakeSqs()
    sqs.list_response = {}

    assert replay_status(sqs, "arn:dlq") == []


def test_cancel_replay_calls_cancel_message_move_task():
    sqs = FakeSqs()
    cancel_replay(sqs, "task-handle-1")

    assert sqs.calls == [("cancel_message_move_task", {"TaskHandle": "task-handle-1"})]


def test_main_start_command_prints_the_task_handle(monkeypatch, capsys):
    sqs = FakeSqs()
    monkeypatch.setattr("ops.dlq_replay.boto3.client", lambda name: sqs)

    exit_code = main(["--queue-url", "https://sqs.example/dlq", "start"])

    assert exit_code == 0
    assert "task-handle-1" in capsys.readouterr().out


def test_main_status_command_prints_results(monkeypatch, capsys):
    sqs = FakeSqs()
    sqs.list_response = {"Results": [{"TaskHandle": "task-handle-1", "Status": "RUNNING"}]}
    monkeypatch.setattr("ops.dlq_replay.boto3.client", lambda name: sqs)

    exit_code = main(["--queue-url", "https://sqs.example/dlq", "status"])

    assert exit_code == 0
    assert "RUNNING" in capsys.readouterr().out


def test_main_cancel_command_requires_task_handle(monkeypatch):
    sqs = FakeSqs()
    monkeypatch.setattr("ops.dlq_replay.boto3.client", lambda name: sqs)

    exit_code = main(["--queue-url", "https://sqs.example/dlq", "cancel", "--task-handle", "task-handle-1"])

    assert exit_code == 0
    assert sqs.calls[-1] == ("cancel_message_move_task", {"TaskHandle": "task-handle-1"})
