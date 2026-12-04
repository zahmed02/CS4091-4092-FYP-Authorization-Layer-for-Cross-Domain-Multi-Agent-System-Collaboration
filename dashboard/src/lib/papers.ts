/** The closest papers, found by following the citation graph around Kim et al. */
export const PAPERS: { ref: string; what: string; reported: string; relation: string }[] = [
  {
    ref: 'Kim et al., Towards a Science of Scaling Agent Systems (arXiv:2512.08296, Nature Machine Intelligence 2026)',
    what: 'Five architectures on six benchmarks, 260 configurations. Defines overhead, message density, redundancy, efficiency and error amplification.',
    reported: 'Overhead from 58% to 515% of a single agent. Independent agents amplify errors 17.2 times, central checking only 4.4 times. Picks the best architecture for 87% of held-out tasks.',
    relation: 'Our base paper. It measures the cost of splitting reasoning work. We measure the cost of authorizing that work, with the same overhead formula.',
  },
  {
    ref: 'Sander et al., Scaling LLM-Driven Multi-Agent Systems (arXiv:2607.27942)',
    what: 'Four design principles and a reference architecture, tested at four complexity levels on terminal engineering tasks with two models.',
    reported: 'Accuracy rises with roughly linear cost growth, but only above a minimum model capability, then falls at high complexity.',
    relation: 'Supports a design where cost grows in a straight line. Our request count grows linearly with agents.',
  },
  {
    ref: 'Venkatesh and Cui, Do Agent Societies Develop Intellectual Elites? (arXiv:2604.02674)',
    what: 'Over 1.5 million interactions. Coordination concentrates in a few agents and extreme events become more frequent as systems grow.',
    reported: 'An integration bottleneck: coordination expands with size, consolidation does not. Their DTI method adds integration where it is lacking.',
    relation: 'Shows that central points become bottlenecks. Our domains keep no per-agent record, so authorization has no such point.',
  },
  {
    ref: 'Li et al., RAPS: Reputation-Aware Publish-Subscribe (arXiv:2602.08009)',
    what: 'Agents exchange messages by declared intent, with a Bayesian reputation watchdog that isolates malicious peers. No central authority.',
    reported: 'Tested on five benchmarks for adaptivity, scalability and robustness.',
    relation: 'Closest on trust. Reputation is learned after a peer misbehaves. Our trust is a signature checked before the first action. The two could be combined.',
  },
  {
    ref: 'Wang et al., MetaGen (arXiv:2601.19290)',
    what: 'Rewrites agent roles and the collaboration graph while a task runs, aiming for lower inference cost.',
    reported: 'About 1.2 million tokens in total, against 8.5 million to 22 million for other topology methods (GPT-4).',
    relation: 'Cost is counted in tokens. Our checks use zero language model tokens.',
  },
]
