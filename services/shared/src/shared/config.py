"""SSM Parameter Store config loading, env-scoped per SPEC.md §8.3.

Every parameter lives at /app/{env}/... . There is no cross-env
fallback: dev and prod are fully separate parameter trees, and a
missing $APP_ENV is a hard error rather than a silent default, since
guessing the environment is exactly how you'd leak prod behavior into
dev or vice versa.
"""
import functools
import os

import boto3


@functools.lru_cache(maxsize=None)
def _ssm_client():
    return boto3.client("ssm")


@functools.lru_cache(maxsize=None)
def get_param(name: str, *, with_decryption: bool = True) -> str:
    """Fetch /app/{env}/{name}. `name` is the path suffix, e.g. "db/url"."""
    env = os.environ["APP_ENV"]
    path = f"/app/{env}/{name}"
    response = _ssm_client().get_parameter(Name=path, WithDecryption=with_decryption)
    return response["Parameter"]["Value"]


def get_db_url() -> str:
    return get_param("db/url")


def get_bedrock_model_id() -> str:
    return get_param("bedrock/model_id", with_decryption=False)


def get_bedrock_haiku_model_id() -> str:
    """Cheap side jobs (SPEC.md section 7.1): confirmation-intent
    classification, draft-edit analysis. Never the main conversation."""
    return get_param("bedrock/haiku_model_id", with_decryption=False)


def get_anthropic_api_key() -> str:
    return get_param("anthropic/api_key")
