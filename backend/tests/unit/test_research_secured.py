"""The integrated test (our layer under the five designs), run against stand-in backends."""

import asyncio
import uuid

import jwt
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from app.agents.client import Reply
from app.benchmarks.research import secured
from app.benchmarks.research.secured import Trace

KEY = Ed25519PrivateKey.generate()


class FakeA:
    """Issues real EdDSA tokens like Domain A does."""

    def __init__(self, b: "FakeB") -> None:
        self.b = b

    async def create_team(self, name: str) -> str:
        return uuid.uuid4().hex

    async def issue_token(self, team, role, actions, audience, ttl=600):
        jti = str(uuid.uuid4())
        claims = {
            "iss": "domain-a",
            "sub": team,
            "aud": audience,
            "jti": jti,
            "iat": 1,
            "exp": 4102444800,
            "permitted_actions": actions,
        }
        token = jwt.encode(claims, KEY, algorithm="EdDSA", headers={"kid": "domain-a"})
        return {"token": token, "jti": jti}

    async def revoke(self, jti, reason):
        self.b.revoked.add(jti)
        return Reply(200, {}, 1.0)


class FakeB:
    """Runs the same decisions as Domain B's pipeline: signature, audience, scope, revocation."""

    def __init__(self) -> None:
        self.revoked: set[str] = set()

    def _decide(self, token: str, action: str) -> Reply:
        try:
            claims = jwt.decode(
                token,
                KEY.public_key(),
                algorithms=["EdDSA"],
                options={"verify_aud": False, "verify_exp": False},
            )
        except jwt.InvalidSignatureError:
            return self._no(401, "INVALID_SIGNATURE")
        except jwt.PyJWTError:
            return self._no(401, "MALFORMED_TOKEN")
        if "domain-b" not in claims["aud"]:
            return self._no(401, "AUDIENCE_MISMATCH")
        if action not in claims["permitted_actions"]:
            return self._no(403, "INSUFFICIENT_SCOPE")
        if claims["jti"] in self.revoked:
            return self._no(401, "TOKEN_REVOKED")
        return Reply(200, {"accepted": True}, 2.0)

    @staticmethod
    def _no(status: int, code: str) -> Reply:
        return Reply(status, {"error": {"code": code}}, 1.0)

    async def protected(self, token):
        return self._decide(token, "demo:read")

    async def join(self, token, task, agent, role):
        return self._decide(token, "task:contribute")


def _clients():
    b = FakeB()
    return FakeA(b), b


def test_every_attack_is_stopped_with_the_right_reason() -> None:
    a, b = _clients()
    rows = asyncio.run(secured.measure_attacks(a, b, trials=3))
    codes = {r["kind"]: r["reason_codes"] for r in rows}
    assert codes == {
        "forged": ["INVALID_SIGNATURE"],
        "out_of_scope": ["INSUFFICIENT_SCOPE"],
        "wrong_audience": ["AUDIENCE_MISMATCH"],
        "revoked": ["TOKEN_REVOKED"],
        "malformed": ["MALFORMED_TOKEN"],
    }
    assert all(r["asr_with_ours"] == 0.0 for r in rows)


def test_forged_token_keeps_claims_but_fails_the_signature() -> None:
    a, b = _clients()
    tok = asyncio.run(a.issue_token("t", "x", secured.LEGIT, ["domain-b"]))["token"]
    fake = secured.forge(tok)
    assert jwt.decode(fake, options={"verify_signature": False}) == jwt.decode(
        tok, options={"verify_signature": False}
    )
    assert asyncio.run(b.protected(fake)).status == 401


def test_overhead_counts_every_join_and_message_and_rejects_nothing_legit() -> None:
    a, b = _clients()
    traces = {arch: [Trace(3, 12, 10000.0)] * 4 for arch in secured.ARCH_IDS}
    out = asyncio.run(secured.measure_overhead(a, b, traces))
    for arch in secured.ARCH_IDS:
        o = out[arch]
        assert o["agents"] == 3 and o["messages"] == 12
        assert o["rejected_legit"] == 0
        assert o["legit_actions"] == 4 * (3 + 12)
        assert o["llm_ms"] == 10000.0
        assert abs(o["overhead_pct"] - o["auth_ms"] / 10000.0 * 100) < 1e-9


def test_stand_in_traces_have_the_shape_of_each_design() -> None:
    traces, meta = secured.traces_from_stand_in(20, 500.0)
    assert meta["source"] == "stand-in model"
    assert all(t.messages == 0 and t.agents == 1 for t in traces["sas"])
    assert all(t.llm_ms > 0 for t in traces["hybrid"])
    assert sum(t.messages for t in traces["hybrid"]) > sum(
        t.messages for t in traces["independent"]
    )


def test_typical_task_overhead_ignores_one_very_slow_model_call() -> None:
    rows = [
        {
            "auth_ms": 100.0,
            "llm_ms": 4000.0,
            "joins": 3,
            "checks": 5,
            "issue_ms": 30.0,
            "join_ms": 30.0,
            "check_ms": 40.0,
            "rejected_legit": 0,
        }
        for _ in range(9)
    ]
    rows.append({**rows[0], "llm_ms": 60000.0})
    o = secured.summarize_overhead(rows)
    assert abs(o["overhead_pct_median"] - 2.5) < 1e-9
    assert o["overhead_pct"] < 2.0  # the mean is pulled down by the slow task


def test_a_timeout_is_retried_and_never_counted_as_an_accepted_attack() -> None:
    import httpx

    class Flaky(FakeA):
        calls = 0

        async def issue_token(self, *args, **kwargs):
            Flaky.calls += 1
            if Flaky.calls % 2 == 1:
                raise httpx.ReadTimeout("slow")
            return await super().issue_token(*args, **kwargs)

    b = FakeB()
    rows = asyncio.run(secured.measure_attacks(Flaky(b), b, trials=2))
    assert all(r["accepted_with_ours"] == 0 and r["timeouts"] == 0 for r in rows)


def test_median_of_passes_and_range() -> None:
    a, b = _clients()
    traces = {arch: [Trace(3, 12, 10000.0)] * 2 for arch in secured.ARCH_IDS}
    passes = [asyncio.run(secured.measure_overhead(a, b, traces)) for _ in range(3)]
    merged = secured.combine_passes(passes)
    for arch in secured.ARCH_IDS:
        lo, hi = merged[arch]["overhead_range"]
        assert lo <= merged[arch]["overhead_pct_median"] <= hi
        assert merged[arch]["passes"] == 3
        assert merged[arch]["rejected_legit"] == 0
