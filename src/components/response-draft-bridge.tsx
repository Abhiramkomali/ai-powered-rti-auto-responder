"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

type PendingTransfer = {
  requestId: string;
  content: string;
};

type ResponseDraftBridgeValue = {
  pendingTransfer: PendingTransfer | null;
  transferDraft: (requestId: string, content: string) => void;
  clearPendingTransfer: () => void;
};

const ResponseDraftBridgeContext =
  createContext<ResponseDraftBridgeValue | null>(null);

export function ResponseDraftBridgeProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [pendingTransfer, setPendingTransfer] =
    useState<PendingTransfer | null>(null);

  const transferDraft = useCallback(
    (requestId: string, content: string) => {
      setPendingTransfer({ requestId, content });
    },
    [],
  );

  const clearPendingTransfer = useCallback(() => {
    setPendingTransfer(null);
  }, []);

  const value = useMemo(
    () => ({
      pendingTransfer,
      transferDraft,
      clearPendingTransfer,
    }),
    [pendingTransfer, transferDraft, clearPendingTransfer],
  );

  return (
    <ResponseDraftBridgeContext.Provider value={value}>
      {children}
    </ResponseDraftBridgeContext.Provider>
  );
}

export function useResponseDraftBridge() {
  return useContext(ResponseDraftBridgeContext);
}