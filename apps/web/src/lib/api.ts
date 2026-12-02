import type {
  AiJobSnapshot,
  AiProviderConfigView,
  BookItem,
  BookList,
  BookResourceItem,
  BookShareStatus,
  ChapterMindMap,
  ConversationMessagesPage,
  ConversationPage,
  CosStorageConfigView,
  CreateBookListInput,
  CreateBookResourceInput,
  CreateDiscussionInput,
  CreateHighlightInput,
  CreateReadingSessionInput,
  DiscoverModelsInput,
  DiscussionItem,
  DoubanBookInfo,
  HighlightItem,
  McpTokenCreated,
  McpTokenItem,
  OAuthAuthorizedAppItem,
  OAuthConsentDecisionInput,
  OAuthConsentInfo,
  ReadingSession,
  SaveAiProviderInput,
  SaveCosStorageConfigInput,
  SaveWebSearchConfigInput,
  SearchIndexPayload,
  StartAiJobInput,
  SystemVersionInfo,
  UpdateBookInput,
  UpdateBookListInput,
  UpdateBookProgressInput,
  UpdateDiscussionInput,
  UpdateHighlightInput,
  UpdateUserPreferencesInput,
  UserPreferences,
  WebSearchConfigView,
} from "@learning-center/shared";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function extractErrorMessage(errBody: unknown, fallback: string): string {
  if (!errBody || typeof errBody !== "object") return fallback;
  const body = errBody as Record<string, unknown>;

  if (typeof body.error_description === "string" && body.error_description.trim()) {
    return body.error_description;
  }
  if (typeof body.error === "string" && body.error.trim()) {
    return body.error;
  }
  if (body.error && typeof body.error === "object") {
    const errObj = body.error as Record<string, unknown>;
    if (Array.isArray(errObj.issues) && errObj.issues.length > 0) {
      const first = errObj.issues[0] as { path?: unknown[]; message?: unknown };
      const msg = typeof first?.message === "string" ? first.message : "";
      const path = Array.isArray(first?.path) ? first.path.map(String).join(".") : "";
      if (msg) return path ? `${path}: ${msg}` : msg;
    }
    if (typeof errObj.message === "string" && errObj.message.trim()) {
      return errObj.message;
    }
  }
  if (typeof body.message === "string" && body.message.trim()) {
    return body.message;
  }
  return fallback;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: "include",
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...init?.headers,
    },
  });

  if (!res.ok) {
    let message = `请求失败 (${res.status})`;
    try {
      const errBody: unknown = await res.json();
      message = extractErrorMessage(errBody, message);
    } catch {
      // ignore non-json
    }
    throw new ApiError(res.status, message);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export const api = {
  // Books
  async listBooks(): Promise<BookItem[]> {
    const data = await request<{ books: BookItem[] }>("/api/books");
    return data.books;
  },
  async listTrashBooks(): Promise<BookItem[]> {
    const data = await request<{ books: BookItem[] }>("/api/books/trash");
    return data.books;
  },
  async getBook(id: string): Promise<BookItem> {
    const data = await request<{ book: BookItem }>(`/api/books/${encodeURIComponent(id)}`);
    return data.book;
  },
  async createDemoBook(): Promise<BookItem> {
    const data = await request<{ book: BookItem }>("/api/books/demo", { method: "POST" });
    return data.book;
  },
  async uploadBook(file: File): Promise<BookItem> {
    const formData = new FormData();
    formData.append("file", file);
    const data = await request<{ book: BookItem }>("/api/books", {
      method: "POST",
      body: formData,
    });
    return data.book;
  },
  async updateBook(id: string, input: UpdateBookInput): Promise<BookItem> {
    const data = await request<{ book: BookItem }>(`/api/books/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
    return data.book;
  },
  async updateBookProgress(id: string, input: UpdateBookProgressInput): Promise<BookItem> {
    const data = await request<{ book: BookItem }>(
      `/api/books/${encodeURIComponent(id)}/progress`,
      {
        method: "PATCH",
        body: JSON.stringify(input),
      },
    );
    return data.book;
  },
  async trashBook(id: string): Promise<{ book: BookItem }> {
    return request(`/api/books/${encodeURIComponent(id)}/trash`, { method: "POST" });
  },
  async restoreBook(id: string): Promise<{ book: BookItem }> {
    return request(`/api/books/${encodeURIComponent(id)}/restore`, { method: "POST" });
  },
  async deleteBook(id: string): Promise<{ deleted: boolean }> {
    return request(`/api/books/${encodeURIComponent(id)}`, { method: "DELETE" });
  },
  async fetchBookArrayBuffer(id: string, signal?: AbortSignal): Promise<ArrayBuffer> {
    const res = await fetch(`/api/books/${encodeURIComponent(id)}/file`, {
      credentials: "include",
      signal,
    });
    if (!res.ok) throw new ApiError(res.status, "书籍文件读取失败");
    return res.arrayBuffer();
  },

  // Book Share
  async getBookShare(id: string): Promise<BookShareStatus> {
    return request(`/api/books/${encodeURIComponent(id)}/share`);
  },
  async createBookShare(id: string): Promise<BookShareStatus> {
    return request(`/api/books/${encodeURIComponent(id)}/share`, { method: "POST" });
  },
  async revokeBookShare(id: string): Promise<void> {
    return request(`/api/books/${encodeURIComponent(id)}/share`, { method: "DELETE" });
  },
  async getPublicBookShare(token: string): Promise<{ title: string; author: string }> {
    return request(`/api/public/book-shares/${encodeURIComponent(token)}`);
  },
  async getPublicBookShareDouban(token: string): Promise<DoubanBookInfo> {
    return request(`/api/public/book-shares/${encodeURIComponent(token)}/douban`);
  },

  // Book Resources
  async listBookResources(bookId: string): Promise<BookResourceItem[]> {
    const data = await request<{ resources: BookResourceItem[] }>(
      `/api/books/${encodeURIComponent(bookId)}/resources`,
    );
    return data.resources;
  },
  async saveBookResource(bookId: string, input: CreateBookResourceInput): Promise<BookResourceItem[]> {
    const data = await request<{ resources: BookResourceItem[] }>(
      `/api/books/${encodeURIComponent(bookId)}/resources`,
      { method: "POST", body: JSON.stringify(input) },
    );
    return data.resources;
  },
  async renameBookResource(bookId: string, imageId: string, title: string): Promise<void> {
    await request(
      `/api/books/${encodeURIComponent(bookId)}/resources/${encodeURIComponent(imageId)}`,
      { method: "PATCH", body: JSON.stringify({ title }) },
    );
  },
  async removeBookResource(bookId: string, imageId: string): Promise<void> {
    await request(
      `/api/books/${encodeURIComponent(bookId)}/resources/${encodeURIComponent(imageId)}`,
      { method: "DELETE" },
    );
  },

  // Search Index & In-book search
  async getSearchIndexStatus(
    bookId: string,
  ): Promise<{ ready: boolean; passageCount: number }> {
    return request(`/api/books/${encodeURIComponent(bookId)}/search-index`);
  },
  async uploadSearchIndex(payload: SearchIndexPayload): Promise<void> {
    await request(`/api/books/${encodeURIComponent(payload.bookId)}/search-index`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },
  async searchBook(
    bookId: string,
    q: string,
    limit = 10,
  ): Promise<{
    query: string;
    indexedPassages: number;
    matches: Array<{
      passageId: string;
      chapter: string;
      href: string;
      cfi?: string;
      score: number;
      text: string;
    }>;
  }> {
    const params = new URLSearchParams({ q, limit: String(limit) });
    return request(`/api/books/${encodeURIComponent(bookId)}/search?${params.toString()}`);
  },

  // Book Lists
  async listBookLists(): Promise<BookList[]> {
    const data = await request<{ bookLists: BookList[] }>("/api/book-lists");
    return data.bookLists;
  },
  async createBookList(input: CreateBookListInput): Promise<BookList> {
    const data = await request<{ bookList: BookList }>("/api/book-lists", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return data.bookList;
  },
  async updateBookList(id: string, input: UpdateBookListInput): Promise<BookList> {
    const data = await request<{ bookList: BookList }>(`/api/book-lists/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
    return data.bookList;
  },
  async deleteBookList(id: string): Promise<void> {
    await request(`/api/book-lists/${encodeURIComponent(id)}`, { method: "DELETE" });
  },

  // Highlights (includes highlights, comments, terms)
  async listHighlights(bookId: string): Promise<HighlightItem[]> {
    const data = await request<{ highlights: HighlightItem[] }>(
      `/api/books/${encodeURIComponent(bookId)}/highlights`,
    );
    return data.highlights;
  },
  async createHighlight(bookId: string, input: CreateHighlightInput): Promise<HighlightItem> {
    const data = await request<{ highlight: HighlightItem }>(
      `/api/books/${encodeURIComponent(bookId)}/highlights`,
      { method: "POST", body: JSON.stringify(input) },
    );
    return data.highlight;
  },
  async updateHighlight(
    bookId: string,
    highlightId: string,
    input: UpdateHighlightInput,
  ): Promise<HighlightItem> {
    const data = await request<{ highlight: HighlightItem }>(
      `/api/books/${encodeURIComponent(bookId)}/highlights/${encodeURIComponent(highlightId)}`,
      { method: "PATCH", body: JSON.stringify(input) },
    );
    return data.highlight;
  },
  async deleteHighlight(bookId: string, highlightId: string): Promise<void> {
    await request(
      `/api/books/${encodeURIComponent(bookId)}/highlights/${encodeURIComponent(highlightId)}`,
      { method: "DELETE" },
    );
  },

  // Reading sessions
  async listReadingSessions(bookId: string): Promise<ReadingSession[]> {
    const data = await request<{ sessions: ReadingSession[] }>(
      `/api/books/${encodeURIComponent(bookId)}/reading-sessions`,
    );
    return data.sessions;
  },
  async saveReadingSession(
    bookId: string,
    input: CreateReadingSessionInput,
  ): Promise<ReadingSession> {
    const data = await request<{ session: ReadingSession }>(
      `/api/books/${encodeURIComponent(bookId)}/reading-sessions`,
      { method: "POST", body: JSON.stringify(input) },
    );
    return data.session;
  },

  // Discussions
  async listDiscussions(bookId: string): Promise<DiscussionItem[]> {
    const data = await request<{ discussions: DiscussionItem[] }>(
      `/api/books/${encodeURIComponent(bookId)}/discussions`,
    );
    return data.discussions;
  },
  async createDiscussion(bookId: string, input: CreateDiscussionInput): Promise<DiscussionItem> {
    const data = await request<{ discussion: DiscussionItem }>(
      `/api/books/${encodeURIComponent(bookId)}/discussions`,
      { method: "POST", body: JSON.stringify(input) },
    );
    return data.discussion;
  },
  async updateDiscussion(
    bookId: string,
    discussionId: string,
    input: UpdateDiscussionInput,
  ): Promise<DiscussionItem> {
    const data = await request<{ discussion: DiscussionItem }>(
      `/api/books/${encodeURIComponent(bookId)}/discussions/${encodeURIComponent(discussionId)}`,
      { method: "PATCH", body: JSON.stringify(input) },
    );
    return data.discussion;
  },
  async deleteDiscussion(bookId: string, discussionId: string): Promise<void> {
    await request(
      `/api/books/${encodeURIComponent(bookId)}/discussions/${encodeURIComponent(discussionId)}`,
      { method: "DELETE" },
    );
  },

  // Mind Maps
  async listMindMaps(bookId: string): Promise<ChapterMindMap[]> {
    const data = await request<{ mindMaps: ChapterMindMap[] }>(
      `/api/books/${encodeURIComponent(bookId)}/mindmaps`,
    );
    return data.mindMaps;
  },
  async deleteMindMap(bookId: string, mindMapId: string): Promise<void> {
    await request(
      `/api/books/${encodeURIComponent(bookId)}/mindmaps/${encodeURIComponent(mindMapId)}`,
      { method: "DELETE" },
    );
  },

  // Conversations & AI Jobs
  async listConversations(bookId?: string): Promise<ConversationPage> {
    const params = new URLSearchParams();
    if (bookId) params.set("bookId", bookId);
    const qs = params.toString();
    return request(`/api/conversations${qs ? `?${qs}` : ""}`);
  },
  async getConversationMessages(conversationId: string): Promise<ConversationMessagesPage> {
    return request(`/api/conversations/${encodeURIComponent(conversationId)}/messages`);
  },
  async markConversationRead(conversationId: string): Promise<void> {
    await request(`/api/conversations/${encodeURIComponent(conversationId)}/read`, {
      method: "POST",
    });
  },
  async deleteConversation(conversationId: string): Promise<void> {
    await request(`/api/conversations/${encodeURIComponent(conversationId)}`, {
      method: "DELETE",
    });
  },
  async startAiJob(input: StartAiJobInput): Promise<AiJobSnapshot> {
    return request("/api/ai/jobs", { method: "POST", body: JSON.stringify(input) });
  },
  async listAiJobs(filters?: { bookId?: string; conversationId?: string }): Promise<AiJobSnapshot[]> {
    const params = new URLSearchParams();
    if (filters?.bookId) params.set("bookId", filters.bookId);
    if (filters?.conversationId) params.set("conversationId", filters.conversationId);
    const qs = params.toString();
    const data = await request<{ jobs: AiJobSnapshot[] }>(`/api/ai/jobs${qs ? `?${qs}` : ""}`);
    return data.jobs;
  },
  async cancelAiJob(jobId: string): Promise<AiJobSnapshot> {
    return request(`/api/ai/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" });
  },
  subscribeAiJob(
    jobId: string,
    onUpdate: (job: AiJobSnapshot) => void,
    onError?: () => void,
  ): () => void {
    const es = new EventSource(`/api/ai/jobs/${encodeURIComponent(jobId)}/events`, {
      withCredentials: true,
    });
    es.addEventListener("job", (event) => {
      try {
        const parsed = JSON.parse((event as MessageEvent<string>).data) as AiJobSnapshot;
        onUpdate(parsed);
        if (!["queued", "running"].includes(parsed.status)) {
          es.close();
        }
      } catch {
        // ignore parse errors
      }
    });
    es.onerror = () => {
      es.close();
      onError?.();
    };
    return () => es.close();
  },
  async discoverAiModels(input: DiscoverModelsInput): Promise<{ baseUrl: string; models: string[] }> {
    return request("/api/ai/models/discover", { method: "POST", body: JSON.stringify(input) });
  },

  // Settings
  async getPreferences(): Promise<UserPreferences> {
    const data = await request<{ preferences: UserPreferences }>("/api/settings/preferences");
    return data.preferences;
  },
  async updatePreferences(input: UpdateUserPreferencesInput): Promise<UserPreferences> {
    const data = await request<{ preferences: UserPreferences }>("/api/settings/preferences", {
      method: "PATCH",
      body: JSON.stringify(input),
    });
    return data.preferences;
  },
  async listAiProviders(): Promise<AiProviderConfigView[]> {
    const data = await request<{ providers: AiProviderConfigView[] }>("/api/settings/ai-providers");
    return data.providers;
  },
  async createAiProvider(input: SaveAiProviderInput): Promise<AiProviderConfigView> {
    const data = await request<{ provider: AiProviderConfigView }>("/api/settings/ai-providers", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return data.provider;
  },
  async updateAiProvider(id: string, input: SaveAiProviderInput): Promise<AiProviderConfigView> {
    const data = await request<{ provider: AiProviderConfigView }>(
      `/api/settings/ai-providers/${encodeURIComponent(id)}`,
      { method: "PUT", body: JSON.stringify(input) },
    );
    return data.provider;
  },
  async deleteAiProvider(id: string): Promise<void> {
    await request(`/api/settings/ai-providers/${encodeURIComponent(id)}`, { method: "DELETE" });
  },
  async getWebSearchConfig(): Promise<WebSearchConfigView> {
    const data = await request<{ config: WebSearchConfigView }>("/api/settings/web-search");
    return data.config;
  },
  async saveWebSearchConfig(input: SaveWebSearchConfigInput): Promise<WebSearchConfigView> {
    const data = await request<{ config: WebSearchConfigView }>("/api/settings/web-search", {
      method: "PUT",
      body: JSON.stringify(input),
    });
    return data.config;
  },
  async getCosStorageConfig(): Promise<CosStorageConfigView> {
    const data = await request<{ config: CosStorageConfigView }>("/api/settings/storage/cos");
    return data.config;
  },
  async saveCosStorageConfig(input: SaveCosStorageConfigInput): Promise<CosStorageConfigView> {
    const data = await request<{ config: CosStorageConfigView }>("/api/settings/storage/cos", {
      method: "PUT",
      body: JSON.stringify(input),
    });
    return data.config;
  },
  async listMcpTokens(): Promise<McpTokenItem[]> {
    const data = await request<{ tokens: McpTokenItem[] }>("/api/settings/mcp-tokens");
    return data.tokens;
  },
  async createMcpToken(name: string): Promise<McpTokenCreated> {
    return request("/api/settings/mcp-tokens", { method: "POST", body: JSON.stringify({ name }) });
  },
  async revokeMcpToken(id: string): Promise<void> {
    await request(`/api/settings/mcp-tokens/${encodeURIComponent(id)}`, { method: "DELETE" });
  },
  async listOAuthApps(): Promise<OAuthAuthorizedAppItem[]> {
    const data = await request<{ apps: OAuthAuthorizedAppItem[] }>("/api/settings/oauth-apps");
    return data.apps;
  },
  async revokeOAuthApp(clientId: string): Promise<void> {
    await request(`/api/settings/oauth-apps/${encodeURIComponent(clientId)}`, { method: "DELETE" });
  },
  async getOAuthConsentInfo(search: string): Promise<OAuthConsentInfo> {
    return request(`/api/oauth/authorize/info${search}`);
  },
  async submitOAuthConsent(input: OAuthConsentDecisionInput): Promise<{ redirectTo: string }> {
    return request("/api/oauth/authorize", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  async getSystemVersion(): Promise<SystemVersionInfo> {
    const data = await request<{ versionInfo: SystemVersionInfo }>("/api/system/version");
    return data.versionInfo;
  },
};
