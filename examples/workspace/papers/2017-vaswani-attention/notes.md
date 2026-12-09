## 2026-01-01 · tr. 2
Model architecture: encoder and decoder stacks of 6 layers each, every layer = multi-head self-attention + position-wise feed-forward, with residual connections and layer norm.

## 2026-01-02 · tr. 3
Scaled dot-product attention: softmax(QKᵀ / √d_k) V. The √d_k scaling keeps the softmax out of regions with tiny gradients when d_k is large.

## 2026-01-02 · agent
Sample agent entry: agent notes are appended with the heading `## <date> · agent` and never change the user's entries above.
