import { useCallback, useEffect, useState } from 'react';
import { deleteAssistantDocument, listAssistantDocuments, uploadAssistantDocument, type AssistantDocumentRef } from '../services/assistantDocuments';

export function useAssistantDocuments(scope: 'public' | 'interns_os', enabled = true) {
  const [documents, setDocuments] = useState<AssistantDocumentRef[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    try { setDocuments(await listAssistantDocuments(scope)); }
    finally { setIsLoading(false); }
  }, [scope]);

  useEffect(() => {
    if (!enabled) return;
    void refresh().catch(() => undefined);
  }, [enabled, refresh]);

  const upload = useCallback(async (file: File) => {
    setIsUploading(true);
    try {
      const document = await uploadAssistantDocument(file, scope);
      setDocuments(current => [document, ...current.filter(item => item.id !== document.id)]);
      return document;
    } finally { setIsUploading(false); }
  }, [scope]);

  const remove = useCallback(async (id: string) => {
    await deleteAssistantDocument(id);
    setDocuments(current => current.filter(document => document.id !== id));
  }, []);

  return { documents, isLoading, isUploading, refresh, upload, remove };
}
