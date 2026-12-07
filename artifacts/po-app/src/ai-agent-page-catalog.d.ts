declare module "virtual:ai-agent-page-catalog" {
  const catalog: {
    groups: Array<{ id: string; label: string; hidden: boolean }>;
    pages: Array<{ path: string; label: string; groupId: string | null; groupLabel: string | null; branch: string | null; hidden: boolean }>;
    routes: Array<{ path: string; module: string | null }>;
  };
  export default catalog;
}
