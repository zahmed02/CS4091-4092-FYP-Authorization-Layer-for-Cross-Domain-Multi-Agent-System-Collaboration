"""Domain A agent. Research runs through the LLM with live web search; the
built-in notes below are only a fallback for the default demo topic."""

TOPIC = "capability-token authorization across trust domains"

_FACTS = [
    (
        "Capability tokens are Ed25519-signed JWTs carrying team, audience domains "
        "and permitted actions, so a domain verifies them using only the issuer's "
        "public key."
    ),
    (
        "Verification is a 7-step pipeline (format, issuer key, signature, expiry, "
        "audience, scope, revocation) and takes a few milliseconds in this prototype."
    ),
    (
        "A revocation registry entry lives only as long as the token's remaining "
        "life, so no standing privilege remains and the registry cleans itself up."
    ),
    (
        "Revocations are pushed to peer domains as signed notices, so a token "
        "revoked in one domain is rejected by the others almost immediately."
    ),
]


class ResearcherAgent:
    name = "researcher-agent"
    home_domain = "domain-a"
    task_role = "researcher"

    def research(self, topic: str | None = None) -> list[str]:
        """Built-in notes, used only when live research is impossible. They are
        about the default topic, so any other topic gets honest placeholders."""
        if topic is None or topic == TOPIC:
            return list(_FACTS)
        return [
            (
                f"Live research on '{topic}' was not available in this run, so no "
                "findings were collected."
            ),
            (
                "Check GROQ_API_KEY in infra/docker/agents.env and the Groq "
                "service, then run the scenario again."
            ),
        ]
