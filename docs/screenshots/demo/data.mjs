// Invented demo content for the README screenshots.
// Papers are well-known public ML/CS papers (bibliographic data only); every note, chat,
// pipeline result and log line below is made up. Nothing here comes from a real workspace.

export const OWNER = 'Alex';

// ---------- papers ----------
// [slug, title, authors, year, venue, arxiv, tags, status, star, page, total, added, last_read, summary, notes[]]
export const PAPERS = [
  {
    slug: '2023-gu-mamba', title: 'Mamba: Linear-Time Sequence Modeling with Selective State Spaces',
    authors: ['Albert Gu', 'Tri Dao'], year: 2023, venue: 'arXiv', arxiv: '2312.00752',
    tags: ['ssm', 'efficiency', 'long-context'], status: 'reading', star: true, progress: { page: 14, total: 36 },
    added: '2026-11-18', last_read: '2026-12-08',
    summary: 'Makes SSM parameters input-dependent (selection) and uses a hardware-aware parallel scan, matching Transformers on language modeling with linear-time inference.',
    notes: [
      ['2026-11-18', 'tr. 3', 'Core claim: the weakness of LTI SSMs is that they cannot do content-based reasoning. Selection = make Δ, B, C functions of the input.'],
      ['2026-11-25', 'tr. 7', 'Selective scan is computed in SRAM, the expanded state never hits HBM. Same trick as FlashAttention, different operator.'],
      ['2026-12-08', 'tr. 14', 'Ablation: selective Δ matters most; selective B/C help less. Check whether this still holds at 1B+ params.'],
    ],
  },
  {
    slug: '2021-gu-s4', title: 'Efficiently Modeling Long Sequences with Structured State Spaces',
    authors: ['Albert Gu', 'Karan Goel', 'Christopher Ré'], year: 2021, venue: 'ICLR 2022', arxiv: '2111.00396',
    tags: ['ssm', 'long-context'], status: 'done', star: true, progress: { page: 32, total: 32 },
    added: '2026-11-02', last_read: '2026-11-16',
    summary: 'S4 parameterizes the state matrix as normal plus low-rank, making long convolution kernels cheap to compute; strong results on Long Range Arena.',
    notes: [
      ['2026-11-10', 'tr. 4', 'HiPPO initialization is what makes the long memory work; random A fails on LRA.'],
      ['2026-11-16', 'tr. 9', 'NPLR + Cauchy kernel. Read the appendix again before the reading group.'],
    ],
  },
  {
    slug: '2017-vaswani-attention', title: 'Attention Is All You Need',
    authors: ['Ashish Vaswani', 'Noam Shazeer', 'Niki Parmar', 'Jakob Uszkoreit', 'Llion Jones', 'Aidan N. Gomez', 'Łukasz Kaiser', 'Illia Polosukhin'],
    year: 2017, venue: 'NeurIPS', arxiv: '1706.03762', tags: ['transformer', 'attention', 'nlp'], status: 'done', star: true,
    progress: { page: 15, total: 15 }, added: '2026-10-20', last_read: '2026-10-28',
    summary: 'Introduces the Transformer, a sequence model built only on attention, without recurrence or convolution.',
    notes: [
      ['2026-10-21', 'tr. 3', 'Scaled dot-product attention: softmax(QKᵀ/√d_k)V. The √d_k keeps softmax out of the flat region.'],
      ['2026-10-28', 'tr. 8', 'Table 3 ablations: number of heads matters less than I expected.'],
    ],
  },
  {
    slug: '2022-dao-flashattention', title: 'FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness',
    authors: ['Tri Dao', 'Daniel Y. Fu', 'Stefano Ermon', 'Atri Rudra', 'Christopher Ré'], year: 2022, venue: 'NeurIPS', arxiv: '2205.14135',
    tags: ['attention', 'efficiency', 'systems'], status: 'reading', star: false, progress: { page: 6, total: 34 },
    added: '2026-11-28', last_read: '2026-12-06',
    summary: 'Tiles attention so the N×N matrix is never materialized in GPU HBM; exact attention with fewer memory reads and writes.',
    notes: [['2026-12-06', 'tr. 5', 'IO complexity argument: Θ(N²d²/M) HBM accesses vs Θ(Nd + N²) for standard attention.']],
  },
  {
    slug: '2023-peng-rwkv', title: 'RWKV: Reinventing RNNs for the Transformer Era',
    authors: ['Bo Peng', 'Eric Alcaide', 'Quentin Anthony'], year: 2023, venue: 'EMNLP Findings', arxiv: '2305.13048',
    tags: ['rnn', 'long-context', 'efficiency'], status: 'reading', star: false, progress: { page: 4, total: 37 },
    added: '2026-12-01', last_read: '2026-12-07', summary: '',
    notes: [['2026-12-07', 'tr. 4', 'Time-mixing with a learned decay w. Compare with Mamba\'s Δ: both are forgetting rates, one static, one input-dependent.']],
  },
  {
    slug: '2021-hu-lora', title: 'LoRA: Low-Rank Adaptation of Large Language Models',
    authors: ['Edward J. Hu', 'Yelong Shen', 'Phillip Wallis', 'Zeyuan Allen-Zhu', 'Yuanzhi Li', 'Shean Wang', 'Lu Wang', 'Weizhu Chen'],
    year: 2021, venue: 'ICLR 2022', arxiv: '2106.09685', tags: ['fine-tuning', 'efficiency'], status: 'done', star: false,
    progress: { page: 26, total: 26 }, added: '2026-10-05', last_read: '2026-10-09',
    summary: 'Freezes the pretrained weights and trains a low-rank update ΔW = BA, cutting trainable parameters by orders of magnitude.',
    notes: [['2026-10-09', 'tr. 7', 'r = 4 is often enough. Apply to W_q and W_v first.']],
  },
  {
    slug: '2020-lewis-rag', title: 'Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks',
    authors: ['Patrick Lewis', 'Ethan Perez', 'Aleksandra Piktus', 'Fabio Petroni', 'Vladimir Karpukhin'], year: 2020, venue: 'NeurIPS', arxiv: '2005.11401',
    tags: ['retrieval', 'nlp'], status: 'todo', star: false, progress: { page: 0, total: 19 },
    added: '2026-12-03', last_read: '', summary: '', notes: [],
  },
  {
    slug: '2022-wei-chain-of-thought', title: 'Chain-of-Thought Prompting Elicits Reasoning in Large Language Models',
    authors: ['Jason Wei', 'Xuezhi Wang', 'Dale Schuurmans', 'Maarten Bosma', 'Brian Ichter', 'Fei Xia', 'Ed Chi', 'Quoc Le', 'Denny Zhou'],
    year: 2022, venue: 'NeurIPS', arxiv: '2201.11903', tags: ['reasoning', 'prompting', 'llm'], status: 'done', star: false,
    progress: { page: 43, total: 43 }, added: '2026-09-12', last_read: '2026-09-20',
    summary: 'Few-shot exemplars with intermediate reasoning steps improve arithmetic, commonsense and symbolic reasoning in large models.',
    notes: [['2026-09-20', 'tr. 5', 'Emergent with scale: no gain below ~100B params in their setup.']],
  },
  {
    slug: '2022-yao-react', title: 'ReAct: Synergizing Reasoning and Acting in Language Models',
    authors: ['Shunyu Yao', 'Jeffrey Zhao', 'Dian Yu', 'Nan Du', 'Izhak Shafran', 'Karthik Narasimhan', 'Yuan Cao'], year: 2022, venue: 'ICLR 2023', arxiv: '2210.03629',
    tags: ['agents', 'reasoning', 'llm'], status: 'todo', star: true, progress: { page: 0, total: 33 },
    added: '2026-12-05', last_read: '', summary: '', notes: [],
  },
  {
    slug: '2020-dosovitskiy-vit', title: 'An Image is Worth 16x16 Words: Transformers for Image Recognition at Scale',
    authors: ['Alexey Dosovitskiy', 'Lucas Beyer', 'Alexander Kolesnikov', 'Dirk Weissenborn', 'Xiaohua Zhai'], year: 2020, venue: 'ICLR 2021', arxiv: '2010.11929',
    tags: ['vision', 'transformer'], status: 'done', star: false, progress: { page: 22, total: 22 },
    added: '2026-08-30', last_read: '2026-09-02',
    summary: 'Splits images into 16×16 patches and feeds them to a plain Transformer; competitive with CNNs when pretrained on large data.',
    notes: [['2026-09-02', 'tr. 4', 'Needs JFT-300M scale to beat ResNets; on ImageNet-1k alone it underperforms.']],
  },
  {
    slug: '2015-he-resnet', title: 'Deep Residual Learning for Image Recognition',
    authors: ['Kaiming He', 'Xiangyu Zhang', 'Shaoqing Ren', 'Jian Sun'], year: 2015, venue: 'CVPR 2016', arxiv: '1512.03385',
    tags: ['vision', 'cnn'], status: 'done', star: false, progress: { page: 12, total: 12 },
    added: '2026-08-14', last_read: '2026-08-15', summary: 'Residual connections let very deep networks train; 152-layer ResNet wins ILSVRC 2015.', notes: [],
  },
  {
    slug: '2020-brown-gpt3', title: 'Language Models are Few-Shot Learners',
    authors: ['Tom B. Brown', 'Benjamin Mann', 'Nick Ryder', 'Melanie Subbiah', 'Jared Kaplan'], year: 2020, venue: 'NeurIPS', arxiv: '2005.14165',
    tags: ['llm', 'scaling'], status: 'todo', star: false, progress: { page: 0, total: 75 },
    added: '2026-11-30', last_read: '', summary: '', notes: [],
  },
];

export function metaYaml(p) {
  const q = (s) => JSON.stringify(s);
  return [
    `title: ${q(p.title)}`,
    `authors: [${p.authors.join(', ')}]`,
    `year: ${p.year}`,
    `venue: ${q(p.venue)}`,
    `url: https://arxiv.org/abs/${p.arxiv}`,
    `tags: [${p.tags.join(', ')}]`,
    `status: ${p.status}`,
    `star: ${p.star}`,
    `progress: {page: ${p.progress.page}, total: ${p.progress.total}}`,
    `added: ${p.added}`,
    `last_read: ${p.last_read || p.added}`,
    `summary: ${q(p.summary)}`,
    '',
  ].join('\n');
}

export function notesMd(p) {
  return p.notes.map(([d, pg, t]) => `## ${d} · ${pg}\n${t}\n`).join('\n');
}

// ---------- free-form files ----------
export const FILES = {
  'notes/reading-plan.md': `# Reading plan, December

Goal: understand why selective SSMs work before the reading group on the 18th.

| Week | Paper | Why |
|---|---|---|
| 49 | S4 → Mamba | lineage of the selection mechanism |
| 50 | FlashAttention, RWKV | IO-aware kernels; another linear-time RNN |
| 51 | ReAct, RAG | for the agent side project |

- [x] S4 appendix B
- [x] Mamba §3.3 (selective scan)
- [ ] FlashAttention §3.1
- [ ] Write the comparison table
`,
  'notes/ssm-ideas.md': `# SSM ideas

Loose ideas, sorted by how cheap they are to test.

1. **Selective Δ only.** Keep B and C fixed, make only Δ input-dependent. The Mamba ablation suggests most of the gain is there.
2. **Chunked scan on consumer GPUs.** Does the hardware-aware scan still win at 16 GB VRAM?
3. **Hybrid layer ratio.** One attention layer every k SSM layers; sweep k.
`,
  'notes/weekly/2026-w49.md': `# Week 49

- Finished S4, halfway through Mamba.
- Pipeline: I7 positive (selective Δ only), I9 killed (no gain over baseline).
- Next: hybrid ratio sweep on the shared GPU box.
`,
  'blog/_drafts/why-plain-files.md': `---
title: "Why I keep my research notes as plain files"
date: 2026-12-09
tags: [workflow, tools]
---

Every tool I have used for notes eventually wanted to own my data. This year I moved everything to Markdown and YAML in one folder, and let AI agents work on the same files I do.

Three things changed:

1. **Agents stopped being a silo.** Claude Code, Codex and a local model all read the same \`papers/\` and \`notes/\`.
2. **Undo is real.** Every agent run is snapshotted, so I review a diff instead of trusting a summary.
3. **Nothing to migrate.** It is a folder. \`git\`, \`rsync\` and \`grep\` still work.
`,
  'shares/reading-group-ssm.html': `<!doctype html><meta charset="utf-8"><title>Reading group: SSMs</title>
<style>body{font:16px system-ui;max-width:720px;margin:40px auto;padding:0 16px}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}</style>
<h1>Reading group: from S4 to Mamba</h1>
<table><tr><th></th><th>S4</th><th>Mamba</th></tr><tr><td>Parameters</td><td>time-invariant</td><td>input-dependent</td></tr><tr><td>Training</td><td>convolution</td><td>parallel scan</td></tr></table>
`,
  'memory/_proposed/prefers-tables.md': `---
name: Prefers comparison tables
description: Alex wants paper comparisons as a short table first, prose after.
type: feedback
source: chat "Compare Mamba and S4"
---

When comparing papers, start with a 3–6 row table, then at most one paragraph.

**Why:** Alex reads on a phone between experiments and skims tables faster.

**How to apply:** any "compare X and Y" request.
`,
};

export const MEMORIES = [
  { name: 'Reading group cadence', description: 'Reading group meets every other Thursday; slides go in shares/.', type: 'project', body: 'Slides are HTML artifacts in `shares/`, one per session.\n\n**Why:** shared with people outside the lab via share links.\n\n**How to apply:** when asked to prepare a session, write `shares/reading-group-<topic>.html`.' },
  { name: 'Cite arXiv ids', description: 'Always include the arXiv id when mentioning a paper.', type: 'feedback', body: 'Write papers as `Title (arXiv:XXXX.XXXXX)`.\n\n**Why:** makes `mynas paper add` a copy-paste away.\n\n**How to apply:** every answer that names a paper.' },
  { name: 'GPU budget', description: 'Shared GPU box: max 2 GPUs for side experiments.', type: 'project', body: 'Do not queue more than 2 GPUs of side experiments on the shared box.\n\n**Why:** the box is shared with other people.\n\n**How to apply:** pipeline lanes and sweeps.' },
];

export const ACTIVITY = [
  ['2026-12-08T08:12:00Z', 'claude', 'Added paper 2023-peng-rwkv from arXiv 2305.13048 (PDF downloaded)'],
  ['2026-12-08T08:40:00Z', 'codex', 'Appended agent note to papers/2021-gu-s4/notes.md'],
  ['2026-12-08T13:05:00Z', 'hub', 'Pipeline ssm-sweep: I7 positive, I9 killed'],
  ['2026-12-09T01:20:00Z', 'claude', 'Proposed memory: prefers-tables'],
  ['2026-12-09T01:31:00Z', 'mcp', 'Searched "selective scan" (6 hits)'],
];

// ---------- research pipeline (as if pushed from a GPU server) ----------
const iso = (d, h) => `2026-12-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00Z`;
export function pipelineStatus(now) {
  return {
    schema: 1,
    name: 'Selective SSM sweep',
    updated: now,
    state: { level: 'ok', text: '2 lanes running on the shared GPU box, 1 waiting for a decision' },
    summary: 'Testing which parts of **selection** matter at small scale. Selective Δ alone recovers most of the gain (I7).',
    blockers: [
      { who: 'me', title: 'Approve the hybrid-ratio sweep (I11)', detail: 'Needs 2 GPUs for ~6 h.', id: 'b-1' },
    ],
    questions: [
      { id: 'q-i11-ratio', title: 'Which hybrid ratios should I11 sweep?', detail: 'One attention layer every k SSM layers.', options: ['k ∈ {2, 4, 8}', 'k ∈ {4, 8, 16}'], default: 'k ∈ {2, 4, 8}' },
    ],
    milestones: [{ what: 'Reading group', at: iso(18, 9), note: 'present I7' }],
    stats: [{ label: 'ideas opened', value: '12' }, { label: 'GPU hours', value: '41' }, { label: 'review rounds', value: '27' }],
    lanes: [
      { lane: 'A', account: 'Claude Code', idea: 'I10', title: 'Chunked scan at 16 GB VRAM', stage: 2, now: 'Profiling chunk sizes 64–512.', next: 'Compare against reference kernel' },
      { lane: 'B', account: 'Codex', idea: 'I12', title: 'Δ initialization from HiPPO', stage: 1, now: 'Baseline runs queued.', next: 'Wait for GPU' },
    ],
    ideas: [
      { id: 'I12', at: iso(8, 16), status: 'run', title: 'Δ initialization from HiPPO', idea: 'Initialize Δ so the SSM starts as HiPPO-LegS.', result: '' },
      { id: 'I11', at: iso(8, 9), status: 'hold', title: 'Hybrid layer ratio', idea: 'One attention layer every k SSM layers.', result: 'Waiting for approval (b-1).' },
      { id: 'I10', at: iso(7, 14), status: 'run', title: 'Chunked scan at 16 GB VRAM', idea: 'Does the hardware-aware scan still win on consumer GPUs?', result: '' },
      { id: 'I9', at: iso(6, 11), status: 'kill', title: 'Selective B/C only', idea: 'Fix Δ, make B and C input-dependent.', result: 'No gain over S4D baseline (−0.1 ppl).', cost: { gpu_h: 6, claude: 4 } },
      { id: 'I8', at: iso(5, 10), status: 'stop', title: 'Gated convolution baseline', idea: 'H3-style gating as a cheap control.', result: 'Stopped: duplicate of an existing result.' },
      { id: 'I7', at: iso(4, 8), status: 'pos', title: 'Selective Δ only', idea: 'Only Δ depends on the input.', result: 'Recovers 82% of full-Mamba gain at 130M params.', cost: { gpu_h: 9, claude: 6, codex: 3 } },
      { id: 'I6', at: iso(2, 15), status: 'pos', title: 'Real vs complex diagonal A', idea: 'S4D-Real vs S4D-Lin on language data.', result: 'Real is as good on text, 1.4× faster.', cost: { gpu_h: 5 } },
    ],
    timeline: [
      { at: iso(8, 16), kind: 'res', title: 'I12 started', text: 'Lane B.' },
      { at: iso(8, 9), kind: 'user', title: 'I11 needs approval', text: 'Added question q-i11-ratio.' },
      { at: iso(6, 12), kind: 'res', title: 'I9 killed', text: 'No gain over baseline.' },
      { at: iso(4, 20), kind: 'res', title: 'I7 positive', text: 'Selective Δ recovers most of the gain.' },
    ],
    charts: [
      {
        title: 'Validation perplexity at 130M params', unit: 'ppl', lower_better: true,
        labels: ['1B tok', '2B tok', '4B tok', '8B tok'],
        series: [
          { name: 'S4D baseline', values: [24.1, 21.3, 19.6, 18.4] },
          { name: 'Selective Δ only (I7)', values: [22.7, 19.9, 18.1, 16.9] },
          { name: 'Full selection', values: [22.4, 19.5, 17.7, 16.5] },
        ],
        note: 'Pile subset, 3 seeds, mean shown.',
      },
    ],
    sections: [{ title: 'What we learned so far', markdown: '1. **Δ carries the selection.** B/C selectivity adds little at this scale.\n2. **Real diagonal A is enough for text.**' }],
    replies: [],
  };
}

export const PIPELINE_PAPERS = [
  { id: '2312.00752', title: 'Mamba: Linear-Time Sequence Modeling with Selective State Spaces', authors: 'Gu, Dao', year: 2023, area: 'ssm', summary: 'Input-dependent SSM parameters with a hardware-aware scan.', ideas: ['I7', 'I9', 'I10'], verified: true, url: 'https://arxiv.org/abs/2312.00752' },
  { id: '2111.00396', title: 'Efficiently Modeling Long Sequences with Structured State Spaces', authors: 'Gu, Goel, Ré', year: 2021, area: 'ssm', summary: 'S4: NPLR state matrix, HiPPO init.', ideas: ['I6', 'I12'], verified: true, url: 'https://arxiv.org/abs/2111.00396' },
  { id: '2206.11893', title: 'On the Parameterization and Initialization of Diagonal State Space Models', authors: 'Gu, Gupta, Goel, Ré', year: 2022, area: 'ssm', summary: 'S4D: diagonal state matrices work as well as DPLR.', ideas: ['I6'], verified: true, url: 'https://arxiv.org/abs/2206.11893' },
  { id: '2212.14052', title: 'Hungry Hungry Hippos: Towards Language Modeling with State Space Models', authors: 'Fu, Dao, Saab, Thomas, Rudra, Ré', year: 2022, area: 'ssm', summary: 'H3 layer; gating plus shift and diagonal SSMs.', ideas: ['I8', 'I11'], verified: true, url: 'https://arxiv.org/abs/2212.14052' },
  { id: '2205.14135', title: 'FlashAttention', authors: 'Dao, Fu, Ermon, Rudra, Ré', year: 2022, area: 'systems', summary: 'IO-aware exact attention.', ideas: ['I10'], verified: true, url: 'https://arxiv.org/abs/2205.14135' },
  { id: '2305.13048', title: 'RWKV: Reinventing RNNs for the Transformer Era', authors: 'Peng et al.', year: 2023, area: 'rnn', summary: 'Linear attention RNN with learned decay.', ideas: [], url: 'https://arxiv.org/abs/2305.13048' },
];

export const PIPELINE_DOCS = {
  'FINDINGS.md': `# Findings

| Idea | Verdict | Note |
|---|---|---|
| I6 | positive | real diagonal A is enough on text |
| I7 | positive | selective Δ recovers 82% of the gain |
| I9 | killed | selective B/C alone does nothing |

Next: hybrid ratio (I11) once approved.
`,
  'IDEAS.md': `# Ideas backlog

- I13: selective Δ + RWKV-style token shift
- I14: does selection help on byte-level data?
`,
};

// ---------- chats driven through the fake agent ----------
export const CHAT_ANSWER = `Here is the short version (arXiv:2111.00396 vs arXiv:2312.00752):

- **Parameters:** S4 is time-invariant (A, B, C, Δ fixed); Mamba makes B, C, Δ **input-dependent**.
- **Training:** S4 uses a long convolution (FFT); Mamba a hardware-aware parallel scan.
- **Inference:** both are recurrent, O(1) state per token.
- **Weak spot:** S4 fails content-based tasks (selective copying); Mamba needs its custom kernel to be fast.

Your note on p. 14 matches the paper's ablation: most of the gain comes from a selective **Δ**. The pipeline's I7 result says the same at 130M params.`;

export const TASK_PROMPT = 'Write a related-work note comparing Mamba and RWKV, and add a short agent entry to the Mamba paper notes.';
