import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export const queryKeys = {
  books: ["books"] as const,
  trashBooks: ["books", "trash"] as const,
  book: (id: string) => ["books", id] as const,
  bookLists: ["book-lists"] as const,
  highlights: (bookId: string) => ["books", bookId, "highlights"] as const,
  discussions: (bookId: string) => ["books", bookId, "discussions"] as const,
  readingSessions: (bookId: string) => ["books", bookId, "reading-sessions"] as const,
  mindMaps: (bookId: string) => ["books", bookId, "mindmaps"] as const,
  resources: (bookId: string) => ["books", bookId, "resources"] as const,
  conversations: (bookId?: string) => ["conversations", bookId ?? "all"] as const,
  conversationMessages: (id: string) => ["conversations", id, "messages"] as const,
  preferences: ["settings", "preferences"] as const,
  aiProviders: ["settings", "ai-providers"] as const,
  webSearch: ["settings", "web-search"] as const,
  cosStorage: ["settings", "storage", "cos"] as const,
  mcpTokens: ["settings", "mcp-tokens"] as const,
  oauthApps: ["settings", "oauth-apps"] as const,
  systemVersion: ["system", "version"] as const,
};

export function useBooksQuery() {
  return useQuery({ queryKey: queryKeys.books, queryFn: () => api.listBooks() });
}

export function useTrashBooksQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.trashBooks,
    queryFn: () => api.listTrashBooks(),
    enabled,
  });
}

export function useBookQuery(bookId: string) {
  return useQuery({
    queryKey: queryKeys.book(bookId),
    queryFn: () => api.getBook(bookId),
    enabled: Boolean(bookId),
  });
}

export function useBookListsQuery() {
  return useQuery({ queryKey: queryKeys.bookLists, queryFn: () => api.listBookLists() });
}

export function useHighlightsQuery(bookId: string) {
  return useQuery({
    queryKey: queryKeys.highlights(bookId),
    queryFn: () => api.listHighlights(bookId),
    enabled: Boolean(bookId),
  });
}

export function useDiscussionsQuery(bookId: string) {
  return useQuery({
    queryKey: queryKeys.discussions(bookId),
    queryFn: () => api.listDiscussions(bookId),
    enabled: Boolean(bookId),
  });
}

export function useReadingSessionsQuery(bookId: string) {
  return useQuery({
    queryKey: queryKeys.readingSessions(bookId),
    queryFn: () => api.listReadingSessions(bookId),
    enabled: Boolean(bookId),
  });
}

export function useMindMapsQuery(bookId: string) {
  return useQuery({
    queryKey: queryKeys.mindMaps(bookId),
    queryFn: () => api.listMindMaps(bookId),
    enabled: Boolean(bookId),
  });
}

export function useBookResourcesQuery(bookId: string) {
  return useQuery({
    queryKey: queryKeys.resources(bookId),
    queryFn: () => api.listBookResources(bookId),
    enabled: Boolean(bookId),
  });
}

export function useConversationsQuery(bookId?: string) {
  return useQuery({
    queryKey: queryKeys.conversations(bookId),
    queryFn: () => api.listConversations(bookId),
    enabled: bookId === undefined || Boolean(bookId),
  });
}

export function useConversationMessagesQuery(conversationId: string | null) {
  return useQuery({
    queryKey: queryKeys.conversationMessages(conversationId ?? ""),
    queryFn: () => api.getConversationMessages(conversationId!),
    enabled: Boolean(conversationId),
  });
}

export function usePreferencesQuery() {
  return useQuery({
    queryKey: queryKeys.preferences,
    queryFn: () => api.getPreferences(),
    staleTime: 60_000,
  });
}

export function useUpdatePreferencesMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.updatePreferences,
    onSuccess: (prefs) => {
      qc.setQueryData(queryKeys.preferences, prefs);
    },
  });
}

export function useAiProvidersQuery() {
  return useQuery({
    queryKey: queryKeys.aiProviders,
    queryFn: () => api.listAiProviders(),
  });
}

export function useWebSearchConfigQuery() {
  return useQuery({
    queryKey: queryKeys.webSearch,
    queryFn: () => api.getWebSearchConfig(),
  });
}

export function useCosStorageConfigQuery() {
  return useQuery({
    queryKey: queryKeys.cosStorage,
    queryFn: () => api.getCosStorageConfig(),
  });
}

export function useMcpTokensQuery() {
  return useQuery({
    queryKey: queryKeys.mcpTokens,
    queryFn: () => api.listMcpTokens(),
  });
}

export function useOAuthAppsQuery() {
  return useQuery({
    queryKey: queryKeys.oauthApps,
    queryFn: () => api.listOAuthApps(),
  });
}
