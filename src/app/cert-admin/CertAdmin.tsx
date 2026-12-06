"use client";

import Image from "next/image";
import Script from "next/script";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import type { CertDto, OpDto } from "@/lib/cert/dto";
import type { Stats } from "@/lib/cert/store";
import { designImage } from "@/lib/certificates";

// ── Telegram WebApp: только то, чем пользуемся ─────────────────────────

type TgWebApp = {
  initData: string;
  ready(): void;
  expand(): void;
  platform?: string;
  isVersionAtLeast?(version: string): boolean;
  showConfirm?(message: string, cb: (ok: boolean) => void): void;
  openLink?(url: string): void;
  openTelegramLink?(url: string): void;
  BackButton?: {
    show(): void;
    hide(): void;
    onClick(cb: () => void): void;
    offClick(cb: () => void): void;
  };
  HapticFeedback?: {
    notificationOccurred(type: "success" | "error" | "warning"): void;
  };
};
declare global {
  interface Window {
    Telegram?: { WebApp?: TgWebApp };
  }
}

const tg = () =>
  typeof window === "undefined" ? undefined : window.Telegram?.WebApp;

/** initData: из скрипта Telegram, а если он не загрузился — из адреса. */
function readInitData(): string {
  const fromSdk = tg()?.initData;
  if (fromSdk) return fromSdk;
  const hash = new URLSearchParams(window.location.hash.slice(1));
  return hash.get("tgWebAppData") ?? "";
}

function confirmAction(message: string): Promise<boolean> {
  const app = tg();
  // Окно Telegram — только в настоящем клиенте (вне его колбэк не придёт) и
  // с версии 6.2; иначе обычный confirm.
  const inTelegram =
    app?.platform &&
    app.platform !== "unknown" &&
    app.isVersionAtLeast?.("6.2");
  if (app?.showConfirm && inTelegram)
    return new Promise((resolve) => app.showConfirm!(message, resolve));
  return Promise.resolve(window.confirm(message));
}

// ── Форматирование ─────────────────────────────────────────────────────

const rub = (n: number) =>
  `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} ₽`;
const dateRu = (d: string) => d.split("-").reverse().join(".");
const fold = (s: string) => s.toLowerCase().replace(/ё/g, "е");

type Filter =
  | "active"
  | "expiring"
  | "scheduled"
  | "used"
  | "expired"
  | "cancelled"
  | "all";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "active", label: "Действуют" },
  { id: "expiring", label: "Истекают" },
  { id: "scheduled", label: "Ждут доставки" },
  { id: "used", label: "Использованы" },
  { id: "expired", label: "Истекли" },
  { id: "cancelled", label: "Аннулированы" },
  { id: "all", label: "Все" },
];

const usable = (c: CertDto) => c.status === "active" || c.status === "partial";

function matchFilter(c: CertDto, f: Filter): boolean {
  switch (f) {
    case "active":
      return usable(c);
    case "expiring":
      return usable(c) && c.daysLeft <= 30;
    case "scheduled":
      return c.pending;
    case "used":
    case "expired":
    case "cancelled":
      return c.status === f;
    case "all":
      return true;
  }
}

function matchQuery(c: CertDto, q: string): boolean {
  const query = fold(q.trim());
  if (!query) return true;
  const code = query.toUpperCase().replace(/[\s-]/g, "");
  if (code.length >= 3 && c.code.replace("-", "").includes(code)) return true;
  let phone = /^[\d\s()+-]+$/.test(query) ? query.replace(/\D/g, "") : "";
  if (phone.length === 11 && /^[78]/.test(phone)) phone = phone.slice(1);
  if (phone.length >= 5 && c.buyer?.replace(/\D/g, "").includes(phone))
    return true;
  return [c.recipient, c.sender, c.buyer, c.wish].some(
    (f) => f && fold(f).includes(query),
  );
}

const STATUS_TONE: Record<CertDto["status"], string> = {
  active: "bg-[#e5f2e8] text-[#1f6b37]",
  partial: "bg-[#fdf1dc] text-[#8a5a00]",
  used: "bg-[#ececec] text-[#555]",
  expired: "bg-[#fbe4e0] text-[#a3301c]",
  cancelled: "bg-[#ececec] text-[#888] line-through",
};

// Цвета темы Telegram с запасными значениями в духе сайта.
const THEME = {
  "--c-bg": "var(--tg-theme-bg-color, #ffffff)",
  "--c-text": "var(--tg-theme-text-color, #000000)",
  "--c-hint": "var(--tg-theme-hint-color, #737373)",
  "--c-card": "var(--tg-theme-secondary-bg-color, #f4f3f0)",
  "--c-btn": "var(--tg-theme-button-color, #000000)",
  "--c-btn-text": "var(--tg-theme-button-text-color, #ffffff)",
  "--c-danger": "var(--tg-theme-destructive-text-color, #a3301c)",
} as CSSProperties;

// ── Экран ──────────────────────────────────────────────────────────────

type ListResponse = {
  certs: CertDto[];
  stats: Stats;
  bot: string | null;
  site: string;
};
type Detail = { cert: CertDto; ops: OpDto[] };

export function CertAdmin() {
  const [initData, setInitData] = useState<string | null>(null);
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("active");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const closeSheet = useCallback(() => setOpenId(null), []);

  const api = useCallback(
    async <T,>(
      action: string,
      payload: Record<string, unknown> = {},
    ): Promise<T> => {
      const res = await fetch("/api/cert-admin", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `tma ${initData ?? ""}`,
        },
        body: JSON.stringify({ action, ...payload }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Ошибка сети");
      return json as T;
    },
    [initData],
  );

  // Перезагрузка списка — сменой счётчика; сам запрос живёт в эффекте.
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  const init = useCallback(() => {
    tg()?.ready();
    tg()?.expand();
    setInitData(readInitData());
  }, []);

  useEffect(() => {
    // Скрипт Telegram мог загрузиться раньше гидратации — тогда onLoad не сработает.
    const now = setTimeout(() => {
      if (tg()) init();
    }, 0);
    // Вне Telegram initData пустой — через полторы секунды покажем подсказку.
    const late = setTimeout(
      () => setInitData((v) => v ?? readInitData()),
      1500,
    );
    return () => {
      clearTimeout(now);
      clearTimeout(late);
    };
  }, [init]);

  useEffect(() => {
    if (!initData) return;
    let live = true;
    api<ListResponse>("list").then(
      (d) => {
        if (!live) return;
        setData(d);
        setError(null);
      },
      (e: Error) => {
        if (live) setError(e.message);
      },
    );
    return () => {
      live = false;
    };
  }, [initData, api, version]);

  const list = useMemo(
    () =>
      (data?.certs ?? []).filter((c) =>
        query ? matchQuery(c, query) : matchFilter(c, filter),
      ),
    [data, filter, query],
  );
  const counts = useMemo(() => {
    const all = data?.certs ?? [];
    return Object.fromEntries(
      FILTERS.map((f) => [
        f.id,
        all.filter((c) => matchFilter(c, f.id)).length,
      ]),
    );
  }, [data]);

  return (
    <div
      style={THEME}
      className="min-h-svh bg-[var(--c-bg)] text-[var(--c-text)]"
    >
      <Script
        src="https://telegram.org/js/telegram-web-app.js"
        strategy="afterInteractive"
        onLoad={init}
      />

      {initData === "" ? (
        <Centered>
          <p className="text-lg font-semibold">Таблица сертификатов</p>
          <p className="mt-2 text-[var(--c-hint)]">
            Откройте её кнопкой «Таблица» в чате с ботом.
          </p>
        </Centered>
      ) : error && !data ? (
        <Centered>
          <p className="text-lg font-semibold">Не открылось</p>
          <p className="mt-2 text-[var(--c-hint)]">{error}</p>
          <button
            type="button"
            onClick={reload}
            className="mt-6 rounded-full bg-[var(--c-btn)] px-6 py-3 text-sm font-medium text-[var(--c-btn-text)]"
          >
            Повторить
          </button>
        </Centered>
      ) : !data ? (
        <Centered>
          <p className="text-[var(--c-hint)]">Загружаю…</p>
        </Centered>
      ) : (
        <main className="mx-auto max-w-2xl px-4 pt-4 pb-10">
          <h1 className="text-xl font-bold">Сертификаты</h1>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <Tile label="Действуют" value={String(data.stats.activeCount)} />
            <Tile label="На руках" value={rub(data.stats.activeBalance)} />
            <Tile
              label="Истекают"
              value={String(data.stats.expiringCount)}
              hint="за 30 дней"
            />
          </div>

          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Код, имя или телефон"
            className="mt-4 h-11 w-full rounded-xl bg-[var(--c-card)] px-4 text-base outline-none placeholder:text-[var(--c-hint)]"
          />
          {!query ? (
            <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1">
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilter(f.id)}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm ${
                    filter === f.id
                      ? "bg-[var(--c-btn)] text-[var(--c-btn-text)]"
                      : "bg-[var(--c-card)]"
                  }`}
                >
                  {f.label} · {counts[f.id]}
                </button>
              ))}
            </div>
          ) : null}

          <ul className="mt-3 flex flex-col gap-2">
            {list.map((c) => (
              <li key={c.id}>
                <Row cert={c} onOpen={() => setOpenId(c.id)} />
              </li>
            ))}
          </ul>
          {!list.length ? (
            <p className="mt-10 text-center text-[var(--c-hint)]">
              {query ? "Ничего не нашлось." : "Здесь пока пусто."}
            </p>
          ) : null}
        </main>
      )}

      {openId !== null && data ? (
        <CertSheet
          id={openId}
          api={api}
          bot={data.bot}
          site={data.site}
          onClose={closeSheet}
          onChanged={reload}
        />
      ) : null}
    </div>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center px-8 text-center">
      {children}
    </div>
  );
}

function Tile({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="rounded-xl bg-[var(--c-card)] px-3 py-2.5">
      <p className="text-xs text-[var(--c-hint)]">{label}</p>
      <p className="mt-0.5 text-base font-semibold whitespace-nowrap">
        {value}
      </p>
      {hint ? <p className="text-[11px] text-[var(--c-hint)]">{hint}</p> : null}
    </div>
  );
}

function Thumb({ design }: { design: string }) {
  const src = designImage(design);
  return (
    <span className="relative block aspect-[3/2] w-16 shrink-0 overflow-hidden rounded-md bg-[var(--c-card)]">
      {src ? (
        <Image src={src} alt="" fill sizes="64px" className="object-cover" />
      ) : null}
    </span>
  );
}

function Progress({ cert }: { cert: CertDto }) {
  const pct = cert.nominal
    ? Math.max(0, Math.min(100, (cert.balance / cert.nominal) * 100))
    : 0;
  return (
    <span className="block h-1 overflow-hidden rounded-full bg-[var(--c-card)]">
      <span
        className="block h-full rounded-full bg-[var(--c-text)] opacity-60"
        style={{ width: `${pct}%` }}
      />
    </span>
  );
}

function Badge({ cert }: { cert: CertDto }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${STATUS_TONE[cert.status]}`}
    >
      {cert.pending ? "Ждёт доставки" : cert.statusLabel}
    </span>
  );
}

function Row({ cert, onOpen }: { cert: CertDto; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-3 rounded-xl bg-[var(--c-card)] p-2.5 text-left"
    >
      <Thumb design={cert.design} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="truncate text-sm font-semibold">
            {cert.recipient ?? cert.buyer ?? "Без имени"}
          </span>
          <Badge cert={cert} />
        </span>
        <span className="mt-0.5 flex items-center justify-between gap-2 text-xs text-[var(--c-hint)]">
          <span className="tracking-wide">{cert.code}</span>
          <span>
            {cert.balance === cert.nominal
              ? rub(cert.nominal)
              : `${rub(cert.balance)} из ${rub(cert.nominal)}`}
          </span>
        </span>
        <span className="mt-1.5 flex items-center gap-2">
          <span className="flex-1">
            <Progress cert={cert} />
          </span>
          <span className="text-[11px] text-[var(--c-hint)]">
            до {dateRu(cert.expiresOn)}
          </span>
        </span>
      </span>
    </button>
  );
}

// ── Карточка ───────────────────────────────────────────────────────────

type Api = <T>(action: string, payload?: Record<string, unknown>) => Promise<T>;

function CertSheet({
  id,
  api,
  bot,
  site,
  onClose,
  onChanged,
}: {
  id: number;
  api: Api;
  bot: string | null;
  site: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    text: string;
    error?: boolean;
  } | null>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");

  useEffect(() => {
    api<Detail>("get", { id }).then(setDetail, (e: Error) =>
      setMessage({ text: e.message, error: true }),
    );
  }, [api, id]);

  // Системная кнопка «Назад» Telegram закрывает карточку.
  useEffect(() => {
    const back = tg()?.BackButton;
    back?.show();
    back?.onClick(onClose);
    return () => {
      back?.offClick(onClose);
      back?.hide();
    };
  }, [onClose]);

  const run = async (
    action: string,
    payload: Record<string, unknown>,
    done: string,
  ) => {
    setBusy(true);
    setMessage(null);
    try {
      setDetail(await api<Detail>(action, { id, ...payload }));
      setMessage({ text: done });
      tg()?.HapticFeedback?.notificationOccurred("success");
      onChanged();
      return true;
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
      tg()?.HapticFeedback?.notificationOccurred("error");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const cert = detail?.cert;
  const value = Number(amount.replace(/\D/g, ""));

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[var(--c-bg)]">
      <div className="mx-auto max-w-2xl px-4 pt-3 pb-12">
        <button
          type="button"
          onClick={onClose}
          className="text-sm text-[var(--c-hint)]"
        >
          ← Все сертификаты
        </button>
        {!cert ? (
          <p className="mt-10 text-center text-[var(--c-hint)]">
            {message?.text ?? "Загружаю…"}
          </p>
        ) : (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- картинка с нашего маршрута, кеш по версии */}
            <img
              src={cert.imageUrl}
              alt=""
              width={1536}
              height={1024}
              className="mt-3 aspect-[3/2] w-full rounded-xl bg-[var(--c-card)] object-cover"
            />

            <div className="mt-4 flex items-center justify-between gap-3">
              <h2 className="text-xl font-bold tracking-wide">{cert.code}</h2>
              <Badge cert={cert} />
            </div>
            <p className="mt-2 text-2xl font-semibold">
              {rub(cert.balance)}{" "}
              <span className="text-base font-normal text-[var(--c-hint)]">
                из {rub(cert.nominal)}
              </span>
            </p>
            <div className="mt-2">
              <Progress cert={cert} />
            </div>

            {message ? (
              <p
                className={`mt-4 rounded-xl px-4 py-3 text-sm ${message.error ? "bg-[#fbe4e0] text-[#a3301c]" : "bg-[#e5f2e8] text-[#1f6b37]"}`}
              >
                {message.text}
              </p>
            ) : null}

            <dl className="mt-4 divide-y divide-[var(--c-card)] text-sm">
              <Info
                label="Действует до"
                value={`${dateRu(cert.expiresOn)}${usable(cert) ? ` · ещё ${cert.daysLeft} дн.` : ""}`}
              />
              <Info label="Кому" value={cert.recipient} />
              <Info label="От кого" value={cert.sender} />
              <Info
                label="Пожелание"
                value={cert.wish ? `«${cert.wish}»` : null}
              />
              <Info label="Покупатель" value={cert.buyer} />
              <Info
                label="Дизайн"
                value={`${cert.designName}${cert.showAmount ? "" : " · без суммы на картинке"}`}
              />
              <Info label="Выпущен" value={cert.issued} />
              {cert.delivery ? (
                <Info
                  label="Доставка"
                  value={`${cert.delivery} · ${cert.pending ? "ждёт" : "отправлено"}`}
                />
              ) : null}
              {cert.cancelReason ? (
                <Info label="Причина" value={cert.cancelReason} />
              ) : null}
            </dl>

            {usable(cert) ? (
              <Section title="Списать">
                <div className="flex gap-2">
                  <input
                    inputMode="numeric"
                    value={amount ? rub(value).replace(" ₽", "") : ""}
                    onChange={(e) =>
                      setAmount(e.target.value.replace(/\D/g, "").slice(0, 7))
                    }
                    placeholder="Сумма, ₽"
                    className="h-11 min-w-0 flex-1 rounded-xl bg-[var(--c-card)] px-4 text-base outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setAmount(String(cert.balance))}
                    className="h-11 shrink-0 rounded-xl bg-[var(--c-card)] px-3 text-sm"
                  >
                    Весь остаток
                  </button>
                </div>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={200}
                  placeholder="За что — например, разбор гардероба"
                  className="mt-2 h-11 w-full rounded-xl bg-[var(--c-card)] px-4 text-base outline-none"
                />
                <Primary
                  disabled={busy || !value}
                  onClick={async () => {
                    if (
                      !(await confirmAction(
                        `Списать ${rub(value)} с ${cert.code}? Останется ${rub(cert.balance - value)}.`,
                      ))
                    )
                      return;
                    if (
                      await run(
                        "redeem",
                        { amount: value, note },
                        `Списано ${rub(value)}.`,
                      )
                    ) {
                      setAmount("");
                      setNote("");
                    }
                  }}
                >
                  Списать {value ? rub(value) : ""}
                </Primary>
              </Section>
            ) : null}

            <Section title="Действия">
              <div className="grid grid-cols-2 gap-2">
                {cert.status !== "cancelled" ? (
                  <Secondary
                    disabled={busy}
                    onClick={() =>
                      void run(
                        "send",
                        {},
                        "Отправлено в чат с ботом — перешлите клиенту.",
                      )
                    }
                  >
                    📤 Отправить в чат
                  </Secondary>
                ) : null}
                <Secondary
                  onClick={() => {
                    const app = tg();
                    if (app?.openLink) app.openLink(`${site}${cert.pageUrl}`);
                    else window.open(cert.pageUrl, "_blank");
                  }}
                >
                  Страница получателя
                </Secondary>
                {bot && cert.status !== "cancelled" ? (
                  <Secondary
                    onClick={() =>
                      tg()?.openTelegramLink?.(
                        `https://t.me/${bot}?start=c${cert.id}`,
                      )
                    }
                  >
                    ✏️ Исправить в боте
                  </Secondary>
                ) : null}
              </div>
              {cert.status !== "cancelled" ? (
                <>
                  <p className="mt-4 text-xs text-[var(--c-hint)]">
                    Продлить срок
                  </p>
                  <div className="mt-1.5 grid grid-cols-3 gap-2">
                    {[1, 3, 6].map((m) => (
                      <Secondary
                        key={m}
                        disabled={busy}
                        onClick={async () => {
                          if (
                            await confirmAction(
                              `Продлить ${cert.code} на ${m} мес.?`,
                            )
                          )
                            await run("extend", { months: m }, "Срок продлён.");
                        }}
                      >
                        +{m} мес.
                      </Secondary>
                    ))}
                  </div>
                </>
              ) : null}
            </Section>

            {detail.ops.length ? (
              <Section title="История">
                <ul className="divide-y divide-[var(--c-card)] text-sm">
                  {detail.ops.map((op) => (
                    <li
                      key={op.id}
                      className="flex items-start justify-between gap-3 py-2.5"
                    >
                      <span>{op.line}</span>
                      {op.canReverse ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            if (
                              await confirmAction(
                                "Отменить это списание? Сумма вернётся на сертификат.",
                              )
                            )
                              await run(
                                "reverse",
                                { operationId: op.id },
                                "Списание отменено.",
                              );
                          }}
                          className="shrink-0 text-[var(--c-danger)]"
                        >
                          отменить
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}

            <Section
              title={
                cert.status === "cancelled" ? "Аннулирован" : "Аннулировать"
              }
            >
              {cert.status === "cancelled" ? (
                <Secondary
                  disabled={busy}
                  onClick={() =>
                    void run("restore", {}, "Сертификат снова действует.")
                  }
                >
                  ♻️ Вернуть из аннулированных
                </Secondary>
              ) : (
                <>
                  <input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    maxLength={200}
                    placeholder="Причина — например, возврат денег"
                    className="h-11 w-full rounded-xl bg-[var(--c-card)] px-4 text-base outline-none"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      if (
                        await confirmAction(
                          `Аннулировать ${cert.code}? Списывать по нему будет нельзя, вернуть можно.`,
                        )
                      )
                        await run("cancel", { reason }, "Аннулирован.");
                    }}
                    className="mt-2 h-11 w-full rounded-xl border border-[var(--c-danger)] text-sm font-medium text-[var(--c-danger)] disabled:opacity-50"
                  >
                    Аннулировать
                  </button>
                </>
              )}
            </Section>
          </>
        )}
      </div>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex gap-3 py-2.5">
      <dt className="w-28 shrink-0 text-[var(--c-hint)]">{label}</dt>
      <dd className="min-w-0 flex-1 break-words">{value || "—"}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-7">
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-[var(--c-hint)] uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

function Primary({
  children,
  ...props
}: {
  children: ReactNode;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      {...props}
      className="mt-2 h-12 w-full rounded-xl bg-[var(--c-btn)] text-sm font-semibold text-[var(--c-btn-text)] disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function Secondary({
  children,
  ...props
}: {
  children: ReactNode;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      {...props}
      className="h-11 w-full rounded-xl bg-[var(--c-card)] px-3 text-sm font-medium disabled:opacity-40"
    >
      {children}
    </button>
  );
}
