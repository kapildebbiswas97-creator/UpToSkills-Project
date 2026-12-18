const DB_NAME = 'uptoskills_assistant_voice_messages_v1';
const STORE_NAME = 'messages';

function openVoiceMessageDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('This browser cannot save voice messages on this device.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('Local voice message storage could not be opened.'));
    request.onblocked = () => reject(new Error('Local voice message storage is busy in another tab.'));
  });
}

export async function saveAssistantVoiceMessage(id: string, blob: Blob): Promise<void> {
  const db = await openVoiceMessageDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put({ id, blob, mimeType: blob.type, savedAt: Date.now() });
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(new Error('The voice message could not be saved on this device.'));
    transaction.onabort = () => reject(new Error('The voice message could not be saved on this device.'));
  }).finally(() => db.close());
}

export async function loadAssistantVoiceMessage(id: string): Promise<Blob | null> {
  const db = await openVoiceMessageDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readonly');
    const request = transaction.objectStore(STORE_NAME).get(id);
    request.onsuccess = () => resolve(request.result?.blob instanceof Blob ? request.result.blob : null);
    request.onerror = () => reject(new Error('The saved voice message could not be loaded.'));
    transaction.oncomplete = () => db.close();
    transaction.onerror = () => db.close();
  });
}

export async function deleteAssistantVoiceMessages(ids: string[]): Promise<void> {
  if (!ids.length || typeof indexedDB === 'undefined') return;
  const db = await openVoiceMessageDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    ids.forEach(id => store.delete(id));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(new Error('Local voice message cleanup failed.'));
    transaction.onabort = () => reject(new Error('Local voice message cleanup failed.'));
  }).finally(() => db.close());
}
