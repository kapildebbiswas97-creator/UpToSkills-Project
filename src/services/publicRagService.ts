import { kdOrchestrator } from './ai/agents/kdOrchestrator';
import { RagResponse, ConversationMessage } from '../types';

export class PublicRagService {
  /**
   * Asynchronous query handler that checks live LLM provider first if configured,
   * otherwise delegates to the grounded local reasoning engine.
   */
  public async queryAsync(
    userQuestion: string,
    history: ConversationMessage[] = [],
    options?: { signal?: AbortSignal; onToken?: (token: string) => void; onStreamReset?: () => void; documentIds?: string[] }
  ): Promise<RagResponse> {
    return kdOrchestrator.query(userQuestion, history, 'public', options);
  }

  /**
   * Synchronous query handler implementing local knowledge retrieval,
   * natural conversation intent recognition, and structured technical explanations.
   */
  public query(userQuestion: string, history: ConversationMessage[] = []): RagResponse {
    return kdOrchestrator.querySync(userQuestion, history, 'public');
  }
}

export const publicRagService = new PublicRagService();
