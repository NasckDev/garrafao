"use client";

import { useEffect } from "react";
import { claimGroups, myGroups, useMe } from "@/api/account";
import { saveGroup, setPersisted, getPersisted } from "@/lib/storage";

const CLAIM_KEY = "garrafao:grupos-vinculados";

/**
 * Com a conta ativa: vincula uma vez os grupos que este aparelho já tinha (convite + token) e traz para a lista
 * os grupos da conta que ainda não estão aqui. Silencioso: se falhar, tenta de novo na próxima visita.
 */
export function AccountSync() {
  const me = useMe();
  const id = me.data?.id ?? null;
  useEffect(() => {
    if (!id) return;
    let alive = true;
    (async () => {
      const local = getPersisted().groups.filter((g) => g.token);
      let claimedFor: string | null = null;
      try {
        claimedFor = window.localStorage.getItem(CLAIM_KEY);
      } catch {
        claimedFor = null;
      }
      if (local.length && claimedFor !== id) {
        await claimGroups(local.slice(0, 20).map((g) => ({ code: g.code, token: g.token })));
        try {
          window.localStorage.setItem(CLAIM_KEY, id);
        } catch {
          /* sem armazenamento: tenta de novo na próxima visita */
        }
      }
      const groups = await myGroups();
      if (!alive) return;
      setPersisted((current) =>
        groups.reduce((state, { group, member }) => {
          const existing = state.groups.find((g) => g.code === group.code);
          return saveGroup(state, { code: group.code, name: group.name, memberId: member.id, nickname: member.nickname, token: existing?.token ?? "" });
        }, current),
      );
    })().catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [id]);
  return null;
}
