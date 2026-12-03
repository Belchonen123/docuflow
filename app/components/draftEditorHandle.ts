export type DraftEditorHandle = {
  getHtml: () => string;
  insertClause: (
    plainText: string,
    opts?: { category?: string },
  ) => void;
};
