/** Abertura: uma vez por sessão do navegador, em qualquer rota, menos na entrada por convite de palpites. */
export const INTRO_SESSION_KEY = "garrafao:abertura";

const NO_INTRO = ["/palpites/entrar/"];
/** Links que alguém mandou: a escolha automática de times nunca cobre o que a pessoa veio ver. */
const NO_TEAM_PICKER = ["/palpites/entrar/", "/jogo/", "/comparar/"];

export function shouldPlayIntro(pathname: string, seenThisSession: boolean, reducedMotion: boolean): boolean {
  return !seenThisSession && !reducedMotion && !NO_INTRO.some((prefix) => pathname.startsWith(prefix));
}

export function shouldAskTeams(pathname: string, state: { intro?: true; teams: readonly string[]; skipTeam?: true }, firstVisit: boolean): boolean {
  return firstVisit && state.teams.length === 0 && !state.skipTeam && !NO_TEAM_PICKER.some((prefix) => pathname.startsWith(prefix));
}

export function introSeen(session: Pick<Storage, "getItem"> | null): boolean {
  try {
    return session?.getItem(INTRO_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

export function markIntroSeen(session: Pick<Storage, "setItem"> | null) {
  try {
    session?.setItem(INTRO_SESSION_KEY, "1");
  } catch {
    /* sem sessionStorage: a abertura volta na próxima página, sem prejuízo */
  }
}
