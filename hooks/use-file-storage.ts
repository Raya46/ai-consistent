import { FileObject } from "./use-file-upload";
import { extractTextFromFile } from "@/lib/pdf-utils";
import { useCallback } from "react";

export interface StoredFile {
  name: string;
  size: number;
  type: string;
  key: string;
  textContent?: string;
}

export interface FileMetadata {
  type: string;
  name: string;
  size: number;
  lastModified: number;
  fileType: string;
  count?: number;
  allFiles?: StoredFile[];
}

const DB_NAME = "FileStorageDB";
const DB_VERSION = 5;
const STORE_NAME = "files";

export const useFileStorage = () => {
  const openDB = useCallback((): Promise<IDBDatabase> => {
    return new Promise((resolve, reject) => {
      if (typeof window === "undefined") {
        reject(new Error("IndexedDB is not available on the server side"));
        return;
      }

      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        console.log(`[IndexedDB] Upgrading database to version ${DB_VERSION}`);
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          console.log(`[IndexedDB] Creating object store: ${STORE_NAME}`);
          db.createObjectStore(STORE_NAME);
        }
      };

      request.onsuccess = (event) => {
        resolve((event.target as IDBOpenDBRequest).result);
      };

      request.onerror = (event) => {
        console.error("[IndexedDB] Error opening database:", request.error);
        reject(request.error);
      };
    });
  }, []);

  const clearAllData = useCallback(async (): Promise<void> => {
    // Clear sessionStorage
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("documentFileMeta");
      sessionStorage.removeItem("audioFileMeta");
    }

    try {
      const db = await openDB();
      if (db.objectStoreNames.contains(STORE_NAME)) {
        return new Promise((resolve, reject) => {
          const transaction = db.transaction([STORE_NAME], "readwrite");
          const store = transaction.objectStore(STORE_NAME);
          store.clear();

          transaction.oncomplete = () => {
            console.log("All data cleared successfully");
            resolve();
          };

          transaction.onerror = () => {
            console.error("Error clearing IndexedDB");
            reject(new Error("Error clearing IndexedDB"));
          };
        });
      }
    } catch (error) {
      console.error("Error clearing data:", error);
      throw error;
    }
  }, [openDB]);

  const storeFilesInIndexedDB = useCallback(
    async (files: FileObject[]): Promise<void> => {
      if (typeof window === "undefined") return;

      try {
        // Extract text from all files using the client-side utility
        const filesWithText = await Promise.all(
          files.map(async (fileObj) => {
            try {
              const textContent = await extractTextFromFile(fileObj.file);
              return { ...fileObj, textContent };
            } catch (error) {
              console.error(
                `Error extracting text from ${fileObj.file.name}:`,
                error,
              );
              return { ...fileObj, textContent: "" };
            }
          }),
        );

        const db = await openDB();
        return new Promise((resolve, reject) => {
          const transaction = db.transaction([STORE_NAME], "readwrite");
          const store = transaction.objectStore(STORE_NAME);

          // Clear existing files first to prevent redundancy
          store.clear();

          // Store all files with unique keys
          filesWithText.forEach((fileObj, index: number) => {
            const storeKey = `uploadedDocument_${index}`;
            store.put(fileObj.file, storeKey);

            // Also store the first file with the original key for compatibility
            if (index === 0) {
              store.put(fileObj.file, "uploadedDocument");
            }
          });

          transaction.oncomplete = () => {
            // Store file metadata in sessionStorage for all files
            if (filesWithText.length > 0) {
              const filesData: StoredFile[] = filesWithText.map(
                (fileObj, index) => ({
                  name: fileObj.file.name,
                  size: fileObj.file.size,
                  type: fileObj.file.type,
                  key: `uploadedDocument_${index}`,
                  textContent: fileObj.textContent,
                }),
              );

              const firstFile = filesWithText[0].file;
              const fileData: FileMetadata = {
                type: firstFile.type,
                name: firstFile.name,
                size: firstFile.size,
                lastModified: firstFile.lastModified,
                fileType: "document",
                count: filesWithText.length,
                allFiles: filesData,
              };
              sessionStorage.setItem(
                "documentFileMeta",
                JSON.stringify(fileData),
              );
            }
            resolve();
          };

          transaction.onerror = () => {
            console.error("Error storing files in IndexedDB");
            reject(new Error("Error storing files in IndexedDB"));
          };
        });
      } catch (error) {
        console.error("Error in storeFilesInIndexedDB:", error);
        throw error;
      }
    },
    [openDB],
  );

  const storeAudioFile = useCallback(
    async (file: File): Promise<void> => {
      try {
        const db = await openDB();
        return new Promise((resolve, reject) => {
          const transaction = db.transaction([STORE_NAME], "readwrite");
          const store = transaction.objectStore(STORE_NAME);

          store.put(file, "uploadedAudio");

          transaction.oncomplete = () => {
            // Store audio file metadata in sessionStorage
            const fileData: FileMetadata = {
              type: file.type,
              name: file.name,
              size: file.size,
              lastModified: file.lastModified,
              fileType: "audio",
            };
            sessionStorage.setItem("audioFileMeta", JSON.stringify(fileData));
            resolve();
          };

          transaction.onerror = () => {
            console.error("Error storing audio file in IndexedDB");
            reject(new Error("Error storing audio file in IndexedDB"));
          };
        });
      } catch (error) {
        console.error("Error processing audio file:", error);
        throw error;
      }
    },
    [openDB],
  );

  const storeAudioFiles = useCallback(
    async (files: FileObject[]): Promise<void> => {
      try {
        const db = await openDB();
        return new Promise((resolve, reject) => {
          const transaction = db.transaction([STORE_NAME], "readwrite");
          const store = transaction.objectStore(STORE_NAME);

          // Clear existing audio files first
          // Clear all audio-related keys
          const audioKeys = ["uploadedAudio"];
          for (let i = 0; i < 10; i++) {
            audioKeys.push(`uploadedAudio_${i}`);
          }

          audioKeys.forEach((key) => {
            const deleteRequest = store.delete(key);
            deleteRequest.onerror = () => {
              console.warn(`Failed to delete key ${key}`);
            };
          });

          // Store all audio files with unique keys
          files.forEach((fileObj, index: number) => {
            const storeKey = `uploadedAudio_${index}`;
            store.put(fileObj.file, storeKey);

            // Also store the first file with the original key for compatibility
            if (index === 0) {
              store.put(fileObj.file, "uploadedAudio");
            }
          });

          transaction.oncomplete = () => {
            // Store audio files metadata in sessionStorage for all files
            if (files.length > 0) {
              const filesData: StoredFile[] = files.map((fileObj, index) => ({
                name: fileObj.file.name,
                size: fileObj.file.size,
                type: fileObj.file.type,
                key: `uploadedAudio_${index}`,
              }));

              const firstFile = files[0].file;
              const fileData: FileMetadata = {
                type: firstFile.type,
                name: firstFile.name,
                size: firstFile.size,
                lastModified: firstFile.lastModified,
                fileType: "audio",
                count: files.length,
                allFiles: filesData,
              };
              sessionStorage.setItem("audioFileMeta", JSON.stringify(fileData));
            }
            resolve();
          };

          transaction.onerror = () => {
            console.error("Error storing audio files in IndexedDB");
            reject(new Error("Error storing audio files in IndexedDB"));
          };
        });
      } catch (error) {
        console.error("Error storing audio files:", error);
        throw error;
      }
    },
    [openDB],
  );

  const getFileFromIndexedDB = useCallback(
    async (key: string): Promise<File | null> => {
      try {
        const db = await openDB();
        return new Promise((resolve, reject) => {
          const transaction = db.transaction([STORE_NAME], "readonly");
          const store = transaction.objectStore(STORE_NAME);
          const getRequest = store.get(key);

          getRequest.onsuccess = () => {
            const file = getRequest.result;
            resolve(file || null);
          };

          getRequest.onerror = () => {
            console.error(`Error retrieving file with key ${key}`);
            reject(new Error(`Error retrieving file with key ${key}`));
          };
        });
      } catch (error) {
        console.error("Error getting file:", error);
        throw error;
      }
    },
    [openDB],
  );

  return {
    clearAllData,
    storeFilesInIndexedDB,
    storeAudioFile,
    storeAudioFiles,
    getFileFromIndexedDB,
  };
};
