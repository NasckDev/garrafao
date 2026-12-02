import { FEATURED_IDS } from "./featured";

/**
 * Jogadores do desafio "Quem é o cara?": começa nos destaques do v1 (ids da ESPN). Nome, time e medidas vêm da API.
 * Para crescer, acrescente ids conferidos contra `/api/v1/players/{id}`.
 */
export const CHALLENGE_IDS: readonly string[] = [...FEATURED_IDS];
