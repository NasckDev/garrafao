"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { markAccount, ME_KEY, useMe } from "@/api/account";
import { createStateSync } from "@/lib/stateSync";

/** Liga a sincronização do estado quando há conta e desliga ao sair (os dados continuam no aparelho). */
export function StateSync() {
  const me = useMe();
  const client = useQueryClient();
  const [sync] = useState(() =>
    createStateSync(() => {
      markAccount(false);
      client.setQueryData(ME_KEY, null);
    }),
  );
  const id = me.data?.id ?? null;
  const signedOut = me.data === null;

  useEffect(() => {
    if (id) sync.start(id);
    else if (signedOut) sync.stop();
  }, [id, signedOut, sync]);

  useEffect(() => () => sync.stop(), [sync]);
  return null;
}
