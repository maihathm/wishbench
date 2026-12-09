// routes: Hub gọi qua /api/plugins/<id>/x/<đường dẫn> (trang ui/ dùng mynas.api()).
// commands: agent và người dùng gọi qua `mynas plugin run <id> <lệnh> [args]`.
// ctx: read/write/list/exists/append (đường dẫn tương đối với Wishbench; '@data/...' = thư mục riêng của plugin), yaml, log, today.
export default {
  routes: {
    'GET /hello': async (req, ctx) => ({ message: `Xin chào từ ${ctx.id}`, papers: (await ctx.list('papers')).filter((e) => e.dir).length }),
  },
  commands: {
    hello: { description: 'In lời chào và số paper', run: async (args, ctx) => `Xin chào ${args[0] || ''}. Có ${(await ctx.list('papers')).filter((e) => e.dir).length} paper.` },
  },
  async test(ctx) { await ctx.list('papers'); return 'Đọc được papers/.'; },
};
