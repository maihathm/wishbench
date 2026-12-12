// Invented demo content for the README screenshots.
// Papers are well-known public ML/CS papers (bibliographic data only); every note, chat,
// pipeline result and log line below is made up. Nothing here comes from a real workspace.

export const OWNER = 'Northstar';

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
  return p.notes.map(([date, page, text]) => `## ${date} · ${page}\n${text}\n`).join('\n');
}

// Fictional Northstar reading group. Keep public paper titles in their published language.
const copy = {
  en: {
    memoryTypes: { feedback: 'Working preferences', project: 'Projects and decisions' },
    ask: 'Compare S4 and Mamba for our reading group.',
    summary: 'Mamba uses an input-dependent state space model to process long sequences in linear time.',
    answer: 'S4 uses a fixed transition. Mamba adjusts the step size for each token, so the same layer can retain one observation and forget the next.',
    next: 'Repeat the comparison at 4K tokens.',
    plan: 'Reading plan', review: 'Review the scan benchmark', group: 'Reading group',
    prompt: 'Add the 4K comparison to notes/reading-plan.md.', added: 'Added a 4K comparison to the reading plan.',
    choice: 'Which sequence lengths should we compare?', budget: 'Reserve two GPUs for the next comparison',
    plugin: 'Reading queue', description: 'List the tagged papers for the next reading group.',
    memory: 'Record sequence length', rule: 'Include the sequence length beside each latency measurement.',
    cite: 'Latency notes from the Northstar reading group', page: 'p.',
    model: 'Model', length: 'Tokens', latency: 'Median latency', note: 'At 2K tokens the selective scan took 18 ms on the demo GPU.',
  },
  es: {
    memoryTypes: { feedback: 'Formas de trabajo', project: 'Proyectos y decisiones' },
    ask: 'Compara S4 y Mamba para el grupo de lectura.',
    summary: 'Mamba procesa secuencias largas en tiempo lineal mediante un modelo de espacio de estados que depende de la entrada.',
    answer: 'S4 usa una transición fija. Mamba ajusta el paso en cada token. Así, una misma capa puede conservar una observación y olvidar la siguiente.',
    next: 'Repetir la comparación con 4K tokens.',
    plan: 'Plan de lectura', review: 'Revisar la prueba de latencia', group: 'Grupo de lectura',
    prompt: 'Añade la comparación de 4K a notes/reading-plan.md.', added: 'Añadí la comparación de 4K al plan de lectura.',
    choice: '¿Qué longitudes de secuencia comparamos?', budget: 'Reservar dos GPU para la próxima prueba',
    plugin: 'Cola de lectura', description: 'Lista los artículos etiquetados para la próxima sesión.',
    memory: 'Anotar la longitud', rule: 'Anota la longitud de la secuencia junto a cada medida de latencia.',
    cite: 'Notas de latencia del grupo de lectura Northstar', page: 'pág.',
    model: 'Modelo', length: 'Tokens', latency: 'Latencia mediana', note: 'Con 2K tokens, el escaneo selectivo tardó 18 ms en la GPU de prueba.',
  },
  vi: {
    memoryTypes: { feedback: 'Cách làm việc', project: 'Dự án & quyết định' },
    ask: 'So sánh S4 và Mamba cho buổi đọc chung.',
    summary: 'Mamba xử lý chuỗi dài trong thời gian tuyến tính bằng mô hình không gian trạng thái phụ thuộc vào đầu vào.',
    answer: 'S4 dùng phép chuyển trạng thái cố định. Mamba điều chỉnh bước thời gian cho từng token, nhờ đó cùng một lớp có thể giữ lại quan sát này và quên quan sát kế tiếp.',
    next: 'Lặp lại phép so sánh với 4K token.',
    plan: 'Kế hoạch đọc', review: 'Xem lại phép đo độ trễ', group: 'Nhóm đọc',
    prompt: 'Thêm phép so sánh ở 4K vào notes/reading-plan.md.', added: 'Đã thêm phép so sánh ở 4K vào kế hoạch đọc.',
    choice: 'Nên so sánh những độ dài chuỗi nào?', budget: 'Dành hai GPU cho lần so sánh tới',
    plugin: 'Danh sách đọc', description: 'Liệt kê các bài có gắn thẻ cho buổi đọc chung sắp tới.',
    memory: 'Ghi độ dài chuỗi', rule: 'Ghi độ dài chuỗi bên cạnh mỗi số đo độ trễ.',
    cite: 'Ghi chép về độ trễ của nhóm đọc Northstar', page: 'tr.',
    model: 'Mô hình', length: 'Token', latency: 'Độ trễ trung vị', note: 'Ở độ dài 2K token, phép quét chọn lọc mất 18 ms trên GPU thử nghiệm.',
  },
  'zh-CN': {
    memoryTypes: { feedback: '工作方式', project: '项目与决策' },
    ask: '为读书会比较 S4 和 Mamba。',
    summary: 'Mamba 使用随输入变化的状态空间模型，在线性时间内处理长序列。',
    answer: 'S4 使用固定的状态转移。Mamba 会为每个词元调整步长，因此同一层可以保留当前的观测，再忘掉下一条。',
    next: '将序列长度增加到 4K，再做一次比较。',
    plan: '阅读计划', review: '复核扫描延迟测试', group: '读书会',
    prompt: '在 notes/reading-plan.md 中加入 4K 对照实验。', added: '已将 4K 对照实验加入阅读计划。',
    choice: '应该比较哪些序列长度？', budget: '为下一轮比较预留两块 GPU',
    plugin: '待读论文', description: '列出为下次读书会加了标签的论文。',
    memory: '记录序列长度', rule: '每次记录延迟时，同时注明序列长度。',
    cite: '北辰读书会的延迟实验笔记', page: '页',
    model: '模型', length: '词元数', latency: '延迟中位数', note: '在演示用 GPU 上，选择性扫描处理 2K 个词元需要 18 毫秒。',
  },
  ja: {
    memoryTypes: { feedback: '作業方針', project: 'プロジェクトと決定事項' },
    ask: '輪読会に向けて S4 と Mamba を比較して。',
    summary: 'Mamba は入力に応じて変化する状態空間モデルを使い、長い系列を線形時間で処理する。',
    answer: 'S4 の状態遷移は固定です。Mamba はトークンごとにステップ幅を調整するため、同じ層でも、ある観測を保持し、次の観測を忘れることができます。',
    next: '系列長を 4K にして再度比較する。',
    plan: '輪読計画', review: 'スキャンの遅延測定を確認', group: '輪読会',
    prompt: 'notes/reading-plan.md に系列長 4K の比較を追加して。', added: '輪読計画に系列長 4K の比較を追加しました。',
    choice: 'どの系列長で比較する？', budget: '次の比較用に GPU を 2 台確保する',
    plugin: '輪読リスト', description: '次回の輪読会用にタグを付けた論文を一覧表示します。',
    memory: '系列長を記録', rule: '遅延を測定したら、系列長も併記する。',
    cite: '北極星輪読会の遅延測定ノート', page: 'p.',
    model: 'モデル', length: 'トークン数', latency: '遅延の中央値', note: 'デモ用 GPU では、2K トークンの選択的スキャンに 18 ms かかった。',
  },
  ko: {
    memoryTypes: { feedback: '작업 방식', project: '프로젝트 및 결정 사항' },
    ask: '독서 모임을 위해 S4와 Mamba를 비교해 줘.',
    summary: 'Mamba는 입력에 따라 달라지는 상태 공간 모델로 긴 시퀀스를 선형 시간에 처리한다.',
    answer: 'S4는 고정된 상태 전이를 사용합니다. Mamba는 토큰마다 시간 간격을 조절하므로 같은 층에서도 한 관측값을 기억하고 다음 관측값은 잊을 수 있습니다.',
    next: '시퀀스 길이 4K에서 다시 비교하기.',
    plan: '읽기 계획', review: '스캔 지연 시간 검토', group: '독서 모임',
    prompt: 'notes/reading-plan.md에 길이 4K 비교 실험을 추가해 줘.', added: '읽기 계획에 길이 4K 비교 실험을 추가했습니다.',
    choice: '어떤 시퀀스 길이를 비교할까요?', budget: '다음 실험에 사용할 GPU 두 대 예약',
    plugin: '읽을 논문', description: '다음 독서 모임을 위해 태그를 붙인 논문을 모아 봅니다.',
    memory: '시퀀스 길이 기록', rule: '지연 시간을 측정할 때마다 시퀀스 길이를 함께 기록합니다.',
    cite: '북극성 독서 모임의 지연 시간 실험 노트', page: 'p.',
    model: '모델', length: '토큰 수', latency: '지연 시간 중앙값', note: '데모 GPU에서 토큰 2K개의 선택적 스캔에 18 ms가 걸렸다.',
  },
};

export function workspace(lang) {
  const t = copy[lang];
  const table = `| ${t.model} | ${t.length} | ${t.latency} |
|---|---:|---:|
| S4 | 2048 | 24 ms |
| Mamba | 2048 | 18 ms |`;
  const plan = `# ${t.plan} · Northstar\n\n[[2023-gu-mamba]] · [[2021-gu-s4]]\n\n${table}\n\n- [x] 2K · S4 / Mamba\n`;
  const citation = `@techreport{northstar2026,
  title = {${t.cite}},
  author = {{Northstar Lab}}, year = {2026}, institution = {Northstar Lab}
}`;
  return {
    t, citation, answer: `${t.answer}\n\n${table}\n\n${t.next}`,
    files: {
      'notes/reading-plan.md': plan,
      'shares/reading-group-ssm.md': `# Northstar · ${t.group}\n\n${table}\n`,
      'notes/northstar-2026.bib': citation,
      'memory/_proposed/sequence-length.md': `---\nname: ${t.memory}\ndescription: ${t.rule}\ntype: feedback\nsource: Northstar\n---\n\n${t.rule}\n`,
    },
    memory: { name: t.group, type: 'project', description: t.plan, body: `${t.ask}\n\n${table}` },
    pipeline: {
      schema: 1, name: 'Northstar · SSM', updated: new Date().toISOString(),
      state: { level: 'ok', text: t.note }, summary: t.next,
      milestones: [{ what: t.group, at: new Date().toISOString(), note: t.next }],
      questions: [{ id: 'length', title: t.choice, options: ['2K / 4K', '4K / 8K'], default: '2K / 4K' }],
      blockers: [{ id: 'gpus', who: 'me', title: t.budget, detail: '2 × A100 · 90 min' }],
      stats: [{ label: 'GPU·h', value: '12' }, { label: t.length, value: '2048' }],
      ideas: [{ id: 'I2', title: 'Mamba · 4K', status: 'hold', idea: t.next }, { id: 'I1', title: 'Mamba · 2K', status: 'pos', result: t.note }],
      charts: [{ title: t.latency, unit: 'ms', lower_better: true, labels: ['512', '1024', '2048'], series: [{name:'S4',values:[8,14,24]}, {name:'Mamba',values:[6,10,18]}] }],
    },
  };
}

// The CLI demo uses the English workspace.
export const FILES = workspace('en').files;
export const ACTIVITY = [
  ['2026-12-08T08:12:00Z', 'claude', 'Added paper 2023-peng-rwkv from arXiv 2305.13048 (PDF downloaded)'],
  ['2026-12-08T08:40:00Z', 'codex', 'Appended agent note to papers/2021-gu-s4/notes.md'],
  ['2026-12-08T13:05:00Z', 'hub', 'Pipeline ssm-sweep: I7 positive, I9 killed'],
  ['2026-12-09T01:20:00Z', 'claude', 'Proposed memory: prefers-tables'],
  ['2026-12-09T01:31:00Z', 'mcp', 'Searched "selective scan" (6 hits)'],
];
