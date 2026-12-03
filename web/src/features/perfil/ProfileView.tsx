"use client";

import { useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import {
  accountError,
  createAccount,
  createRecoveryCode,
  loginWithPasskey,
  loginWithRecovery,
  logout,
  ME_KEY,
  registerPasskey,
  renameAccount,
  suggestNicknames,
  useMe,
  useProviders,
  type Profile,
} from "@/api/account";
import { ApiError } from "@/api/client";
import { Skeleton } from "@/components/states";
import { safeProfileImage } from "@/lib/urls";
import { useSyncStatus } from "@/lib/stateSync";
import { passkeysSupported } from "@/lib/webauthn";

const GOOGLE_START = "/api/v1/auth/google/start?return=/perfil";

const GOOGLE_ERRORS: Record<string, string> = {
  "google-cancelado": "Você cancelou o login com Google.",
  "google-outra-conta":
    "Essa conta Google já está ligada a outro apelido. Saia desta conta e entre com o Google para usar aquele apelido.",
  "google-indisponivel":
    "O login com Google está fora do ar agora. Tente mais tarde.",
  "google-tente-depois":
    "Muitas tentativas seguidas. Espere um pouco e tente de novo.",
};

function Notice({
  tone = "info",
  children,
}: {
  tone?: "info" | "ok" | "error";
  children: ReactNode;
}) {
  return (
    <p
      className={`pf-notice ${tone}`}
      role={tone === "error" ? "alert" : "status"}
    >
      {children}
    </p>
  );
}

/** Times, favoritos e sequência acompanham a conta; quando tudo foi enviado, confirma sem jargão. */
function SyncLine() {
  const status = useSyncStatus();
  return (
    <p className="pf-sync">
      Seus times, favoritos e sequência ficam salvos na sua conta.
      {status === "saved" ? <span className="pf-saved" role="status"> Salvo na conta</span> : null}
    </p>
  );
}

/** O apelido é a identidade da pessoa no app: nome grande e o número da tag em destaque. */
export function NickBadge({
  profile,
  size = "big",
}: {
  profile: Pick<Profile, "nickname" | "tag">;
  size?: "big" | "small";
}) {
  return (
    <span className={`nick nick-${size}`}>
      <span className="nick-name">{profile.nickname}</span>
      <span className="nick-tag">#{String(profile.tag).padStart(4, "0")}</span>
    </span>
  );
}

export const GOOGLE_PRIVACY =
  "Usamos seu nome e foto do Google só no seu perfil. No ranking aparece só o seu apelido.";

function GoogleButton({ label }: { label: string }) {
  const note = useId();
  return (
    <span className="google-wrap">
      <a
        className="btn google-btn"
        href={GOOGLE_START}
        aria-describedby={note}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path
            fill="#4285F4"
            d="M22.5 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.5c2.1-1.9 3.3-4.7 3.3-8Z"
          />
          <path
            fill="#34A853"
            d="M12 23c3 0 5.5-1 7.2-2.7l-3.5-2.7c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.2v2.8A11 11 0 0 0 12 23Z"
          />
          <path
            fill="#FBBC05"
            d="M5.8 14.2a6.6 6.6 0 0 1 0-4.3V7.1H2.2a11 11 0 0 0 0 9.9l3.6-2.8Z"
          />
          <path
            fill="#EA4335"
            d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.1-3.1A11 11 0 0 0 2.2 7.1l3.6 2.8C6.7 7.3 9.1 5.4 12 5.4Z"
          />
        </svg>
        {label}
      </a>
      <small className="google-note" id={note}>
        {GOOGLE_PRIVACY}
      </small>
    </span>
  );
}

function Avatar({ profile }: { profile: Profile }) {
  const picture = safeProfileImage(profile.google?.picture);
  if (picture) {
    return (
      <Image
        className="pf-avatar pf-photo"
        src={picture}
        alt={
          profile.google?.name
            ? `Foto de ${profile.google.name}`
            : "Sua foto do Google"
        }
        width={110}
        height={110}
        referrerPolicy="no-referrer"
      />
    );
  }
  return (
    <span className="pf-avatar" aria-hidden="true">
      {profile.nickname.slice(0, 2).toUpperCase()}
    </span>
  );
}

function RenamePanel({
  profile,
  onDone,
}: {
  profile: Profile;
  onDone: (p: Profile) => void;
}) {
  const [value, setValue] = useState(profile.nickname);
  const [options, setOptions] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const loadSuggestions = async () => {
    try {
      setOptions(await suggestNicknames());
    } catch (err) {
      setError(accountError(err));
    }
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const clean = value.replace(/\s+/g, " ").trim();
    if (!clean) return setError("Escolha um apelido.");
    setBusy(true);
    setError("");
    try {
      onDone(await renameAccount(clean));
    } catch (err) {
      setError(accountError(err));
    }
    setBusy(false);
  };
  return (
    <form className="pf-rename" onSubmit={save}>
      <label className="field">
        <span>Novo apelido</span>
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={64}
          autoComplete="nickname"
        />
      </label>
      <div className="pf-suggest">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            className="chip-pick"
            aria-pressed={value === option}
            onClick={() => setValue(option)}
          >
            {option}
          </button>
        ))}
        <button
          type="button"
          className="btn small ghost"
          onClick={() => void loadSuggestions()}
        >
          {options.length ? "Outras sugestões" : "Me dê sugestões"}
        </button>
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <button className="btn" type="submit" disabled={busy}>
        {busy ? "Salvando…" : "Salvar apelido"}
      </button>
    </form>
  );
}

function RecoveryPanel({ onCreated }: { onCreated: () => void }) {
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  if (code) {
    const download = () => {
      const blob = new Blob(
        [
          `Código de recuperação do Garrafão\n\n${code}\n\nGuarde em lugar seguro. Ele mostra só uma vez.\n`,
        ],
        { type: "text/plain" },
      );
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "garrafao-codigo-de-recuperacao.txt";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    };
    return (
      <div className="pf-code">
        <Notice tone="info">
          Anote ou baixe agora: este código aparece uma vez só. Quem tiver o
          código entra na sua conta.
        </Notice>
        <output
          className="pf-code-value"
          aria-label="Seu código de recuperação"
        >
          {code}
        </output>
        <div className="who-links">
          <button
            className="btn small"
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(code);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? "Copiado" : "Copiar código"}
          </button>
          <button className="btn small ghost" type="button" onClick={download}>
            Baixar em arquivo
          </button>
        </div>
      </div>
    );
  }
  return (
    <>
      <button
        className="btn small ghost"
        type="button"
        onClick={async () => {
          try {
            setCode(await createRecoveryCode());
            onCreated();
          } catch (err) {
            setError(accountError(err));
          }
        }}
      >
        Gerar código de recuperação
      </button>
      {error ? <Notice tone="error">{error}</Notice> : null}
    </>
  );
}

function SignInOther({
  onIn,
  google,
  folded = false,
}: {
  onIn: (p: Profile) => void;
  google: boolean;
  /** Com conta ativa, a troca de conta fica recolhida. */
  folded?: boolean;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (task: () => Promise<Profile>) => {
    setBusy(true);
    setError("");
    try {
      onIn(await task());
    } catch (err) {
      setError(accountError(err));
    }
    setBusy(false);
  };
  const title = <h2 id="otherT">Entrar em outra conta</h2>;
  const body = (
    <>
      <p className="muted">
        Já tem apelido em outro aparelho? Entre com a passkey, o código de
        recuperação ou o Google.
      </p>
      <div className="who-links">
        {passkeysSupported() ? (
          <button
            className="btn small"
            type="button"
            disabled={busy}
            onClick={() => void run(loginWithPasskey)}
          >
            Entrar com passkey
          </button>
        ) : null}
        {google ? <GoogleButton label="Entrar com Google" /> : null}
      </div>
      <form
        className="pf-recover"
        onSubmit={(event) => {
          event.preventDefault();
          if (code.trim()) void run(() => loginWithRecovery(code.trim()));
        }}
      >
        <label className="field">
          <span>Código de recuperação</span>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            maxLength={64}
            autoComplete="one-time-code"
            spellCheck={false}
            placeholder="Cole o código aqui"
          />
        </label>
        <button
          className="btn small ghost"
          type="submit"
          disabled={busy || !code.trim()}
        >
          Entrar com o código
        </button>
      </form>
      {error ? <Notice tone="error">{error}</Notice> : null}
    </>
  );
  if (folded) {
    return (
      <details className="card pf-card pf-other">
        <summary>{title}</summary>
        {body}
      </details>
    );
  }
  return (
    <section className="card pf-card" aria-labelledby="otherT">
      {title}
      {body}
    </section>
  );
}

export function ProfileView() {
  const me = useMe();
  const providers = useProviders();
  const client = useQueryClient();
  const search = useSearchParams();
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const google = providers.data?.google === true;
  const googleError = search.get("erro");
  const googleOk = search.get("google") === "ok";
  const set = (profile: Profile | null) => client.setQueryData(ME_KEY, profile);
  const profile = me.data ?? null;

  return (
    <section className="view-in profile" aria-labelledby="pfT">
      <h1 className="vt" id="pfT">
        Perfil
      </h1>
      {googleError?.startsWith("google") ? (
        <Notice tone="error">
          {GOOGLE_ERRORS[googleError] ??
            "O login com Google não deu certo. Tente de novo."}
        </Notice>
      ) : null}
      {googleOk ? (
        <Notice tone="ok">Pronto: sua conta está ligada ao Google.</Notice>
      ) : null}
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

      {me.isPending ? (
        <Skeleton label="Carregando seu perfil…" rows={3} />
      ) : me.isError ? (
        <div className="state state-error" role="alert">
          <h3>{me.error instanceof ApiError && me.error.status === 503 ? "As contas estão fora do ar agora" : "Não deu para abrir seu perfil agora"}</h3>
          <p>{accountError(me.error)}</p>
          <button
            className="btn small"
            type="button"
            onClick={() => void me.refetch()}
          >
            Tentar de novo
          </button>
        </div>
      ) : profile ? (
        <>
          <div className="pf-hero">
            <Avatar profile={profile} />
            <div>
              <p className="pf-kicker">Você joga como</p>
              <NickBadge profile={profile} />
              {profile.google?.name ? (
                <p className="pf-real">
                  {profile.google.name}, pelo Google. Só você vê isso aqui.
                </p>
              ) : null}
              <button
                className="btn small ghost"
                type="button"
                aria-expanded={editing}
                onClick={() => setEditing(!editing)}
              >
                {editing ? "Fechar" : "Trocar apelido"}
              </button>
            </div>
          </div>
          {editing ? (
            <RenamePanel
              profile={profile}
              onDone={(p) => {
                set(p);
                setEditing(false);
                setMessage({
                  tone: "ok",
                  text: `Pronto: agora você é ${p.display}.`,
                });
              }}
            />
          ) : null}
          <dl className="team-stats pf-stats">
            <div>
              <dt>Desafios jogados</dt>
              <dd>{profile.stats.challengesPlayed}</dd>
            </div>
            <div>
              <dt>Desafios resolvidos</dt>
              <dd>{profile.stats.challengesSolved}</dd>
            </div>
            <div>
              <dt>Grupos</dt>
              <dd>{profile.stats.groups}</dd>
            </div>
          </dl>
          <SyncLine />

          <section className="card pf-card" aria-labelledby="keepT">
            <h2 id="keepT">Não perca sua conta</h2>
            <p className="muted">
              Sua conta vive neste aparelho. Ligue um jeito de voltar se trocar
              de celular ou limpar o navegador.
            </p>
            <ul className="pf-keep">
              <li className={profile.linked.passkeys ? "done" : undefined}>
                <strong>Passkey</strong>
                <em>
                  {profile.linked.passkeys
                    ? `${profile.linked.passkeys} ${profile.linked.passkeys === 1 ? "passkey ligada" : "passkeys ligadas"}`
                    : "Entre com o rosto ou a digital, sem senha."}
                </em>
                {passkeysSupported() ? (
                  <button
                    className="btn small"
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        set(await registerPasskey());
                        setMessage({ tone: "ok", text: "Passkey criada." });
                      } catch (err) {
                        setMessage({ tone: "error", text: accountError(err) });
                      }
                      setBusy(false);
                    }}
                  >
                    {profile.linked.passkeys
                      ? "Criar outra passkey"
                      : "Criar passkey"}
                  </button>
                ) : (
                  <em>Este navegador não cria passkeys.</em>
                )}
              </li>
              <li className={profile.linked.recovery ? "done" : undefined}>
                <strong>Código de recuperação</strong>
                <em>
                  {profile.linked.recovery
                    ? "Você já gerou um código. Gerar outro invalida o anterior."
                    : "Um código para entrar de qualquer aparelho."}
                </em>
                <RecoveryPanel onCreated={() => void me.refetch()} />
              </li>
              {google ? (
                <li className={profile.linked.google ? "done" : undefined}>
                  <strong>Google</strong>
                  <em>
                    {profile.linked.google
                      ? "Sua conta Google está ligada."
                      : "Entre com a mesma conta do Google em qualquer aparelho."}
                  </em>
                  {profile.linked.google ? null : (
                    <GoogleButton label="Ligar o Google" />
                  )}
                </li>
              ) : null}
            </ul>
          </section>

          <SignInOther onIn={(p) => set(p)} google={google} folded />

          <div className="pf-out">
            <Link className="btn ghost" href="/palpites">
              Seus grupos
            </Link>
            <button
              className="btn ghost"
              type="button"
              onClick={async () => {
                try {
                  await logout();
                  set(null);
                  setMessage({
                    tone: "ok",
                    text: "Você saiu da conta neste aparelho.",
                  });
                } catch (err) {
                  setMessage({ tone: "error", text: accountError(err) });
                }
              }}
            >
              Sair da conta
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="pf-hero pf-hero-empty">
            <span className="pf-avatar" aria-hidden="true">
              ?
            </span>
            <div>
              <p className="pf-kicker">Ainda sem apelido</p>
              <p className="pf-empty-title">
                Crie seu apelido e entre no ranking do desafio
              </p>
              <button
                className="btn"
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    set(await createAccount());
                  } catch (err) {
                    setMessage({ tone: "error", text: accountError(err) });
                  }
                  setBusy(false);
                }}
              >
                {busy ? "Criando…" : "Criar meu apelido"}
              </button>
            </div>
          </div>
          <SignInOther onIn={(p) => set(p)} google={google} />
        </>
      )}
    </section>
  );
}
