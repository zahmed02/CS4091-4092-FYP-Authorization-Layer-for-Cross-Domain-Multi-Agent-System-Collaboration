"""The five architectures from Kim et al. (2025) must follow their own call formulas."""

from app.benchmarks.research.architectures import ARCH_IDS, SimParams, run_architecture

P = SimParams(tasks=200)


def test_call_counts_follow_table_2_formulas() -> None:
    k, n = P.iters_per_round, P.n
    for r in run_architecture("independent", P):
        assert r.calls == n * r.rounds + 1  # O(nk) + O(1), k = steps the task needs
    for r in run_architecture("decentralized", P):
        assert r.calls == P.debate_rounds * n * k + 1  # O(dnk) + O(1)
    for r in run_architecture("centralized", P):
        assert r.calls == r.rounds * (n * k + 2)  # O(rnk) + O(r)
    for r in run_architecture("hybrid", P):
        assert r.calls == r.rounds * (n * k + 2 + n * P.peer_rounds)  # + O(p)


def test_single_agent_has_no_messages_or_redundancy() -> None:
    for r in run_architecture("sas", P):
        assert r.messages == 0 and r.redundancy == 0.0 and r.agents == 1


def test_same_tasks_and_same_seed_give_same_results() -> None:
    a = [x.calls for x in run_architecture("hybrid", P)]
    b = [x.calls for x in run_architecture("hybrid", P)]
    assert a == b


def test_more_coordination_means_more_turns() -> None:
    mean = {a: sum(r.calls for r in run_architecture(a, P)) / P.tasks for a in ARCH_IDS}
    assert mean["sas"] < mean["independent"] < mean["decentralized"] < mean["hybrid"]
