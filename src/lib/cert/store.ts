import { randomBytes, randomInt } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import {
  VALIDITY_MONTHS,
  addDays,
  addMonths,
  formatDateShort,
  mskDate,
} from "./dates";
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  CODE_PREFIX,
  formatRub,
  normalizeCode,
} from "./text";

/**
 * База сертификатов — один файл SQLite на сервере в Москве (персональные
 * данные клиентов остаются в РФ). Пишут в неё два процесса: бот и сайт
 * (мини-приложение), поэтому WAL и ожидание блокировки.
 *
 * Остаток НЕ хранится: он считается из журнала операций (номинал − списания
 * + отмены списаний). Поэтому история и остаток не могут разойтись, а
 * ошибочное списание исправляется обратной операцией, а не правкой числа.
 *
 * Драйвер — встроенный node:sqlite (Node ≥ 22.5): без нативных пакетов,
 * которые трассировка Next обрезает (как было с sharp). Берём его через
 * process.getBuiltinModule, чтобы сборщики не пытались его разрешать.
 */

// ── Минимальные типы node:sqlite (в @types/node 20 их нет) ─────────────────

type SqlValue = string | number | bigint | null | Uint8Array;
type Row = Record<string, SqlValue>;
interface StatementSync {
  run(...params: SqlValue[]): {
    changes: number | bigint;
    lastInsertRowid: number | bigint;
  };
  get(...params: SqlValue[]): Row | undefined;
  all(...params: SqlValue[]): Row[];
}
export interface Db {
  exec(sql: string): void;
  prepare(sql: string): StatementSync;
  close(): void;
}

function sqlite(): { DatabaseSync: new (path: string) => Db } {
  const proc = process as unknown as {
    getBuiltinModule?: (id: string) => unknown;
  };
  if (!proc.getBuiltinModule)
    throw new Error("Нужен Node ≥ 22.3: нет process.getBuiltinModule");
  return proc.getBuiltinModule("node:sqlite") as {
    DatabaseSync: new (path: string) => Db;
  };
}

const SCHEMA_V1 = `
CREATE TABLE certificates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  token TEXT NOT NULL UNIQUE,
  design TEXT NOT NULL,
  nominal INTEGER NOT NULL CHECK (nominal > 0),
  show_amount INTEGER NOT NULL DEFAULT 1,
  recipient TEXT,
  sender TEXT,
  wish TEXT,
  buyer TEXT,
  issued_at TEXT NOT NULL,
  expires_on TEXT NOT NULL,
  deliver_at TEXT,
  delivered_at TEXT,
  cancelled_at TEXT,
  cancel_reason TEXT,
  expiry_reminded_on TEXT,
  created_by INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE operations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  certificate_id INTEGER NOT NULL REFERENCES certificates(id),
  kind TEXT NOT NULL,
  amount INTEGER,
  note TEXT,
  ref_id INTEGER REFERENCES operations(id),
  created_at TEXT NOT NULL,
  created_by INTEGER NOT NULL
);
CREATE INDEX operations_cert ON operations(certificate_id);
CREATE UNIQUE INDEX operations_one_reversal ON operations(ref_id) WHERE kind = 'reversal';
CREATE TABLE drafts (
  user_id INTEGER PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export function openDb(path: string): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new (sqlite().DatabaseSync)(path);
  db.exec("PRAGMA busy_timeout = 5000");
  if (path !== ":memory:") db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");
  const version = Number(db.prepare("PRAGMA user_version").get()?.user_version);
  if (version < 1) {
    transaction(db, () => {
      db.exec(SCHEMA_V1);
      db.exec("PRAGMA user_version = 1");
    });
  }
  return db;
}

/** Путь к базе: CERT_DB_PATH, а локально — data/certificates.db в проекте. */
export function dbPath(): string {
  return process.env.CERT_DB_PATH || `${process.cwd()}/data/certificates.db`;
}

/**
 * Одно соединение на процесс. В Next модуль может загрузиться в нескольких
 * бандлах (страница, API), поэтому соединение держим на globalThis.
 */
export function getDb(): Db {
  const g = globalThis as unknown as { __certDb?: Db; __certDbPath?: string };
  const path = dbPath();
  if (!g.__certDb || g.__certDbPath !== path) {
    g.__certDb = openDb(path);
    g.__certDbPath = path;
  }
  return g.__certDb;
}

export function transaction<T>(db: Db, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

// ── Модель ─────────────────────────────────────────────────────────────

export type Status = "active" | "partial" | "used" | "expired" | "cancelled";

export const STATUS_LABEL: Record<Status, string> = {
  active: "Активен",
  partial: "Частично использован",
  used: "Использован",
  expired: "Истёк",
  cancelled: "Аннулирован",
};

export type Certificate = {
  id: number;
  code: string;
  token: string;
  design: string;
  nominal: number;
  showAmount: boolean;
  recipient: string | null;
  sender: string | null;
  wish: string | null;
  buyer: string | null;
  issuedAt: string;
  expiresOn: string;
  deliverAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  expiryRemindedOn: string | null;
  createdBy: number;
  /** Растёт при каждой правке — для сброса кеша картинки. */
  version: number;
  redeemed: number;
  balance: number;
  status: Status;
};

export type OperationKind =
  | "issue"
  | "redeem"
  | "reversal"
  | "extend"
  | "cancel"
  | "restore"
  | "edit";

export type Operation = {
  id: number;
  certificateId: number;
  kind: OperationKind;
  amount: number | null;
  note: string | null;
  refId: number | null;
  createdAt: string;
  createdBy: number;
  /** Для списаний: уже отменено обратной операцией. */
  reversed: boolean;
};

/** Статус на дату. Использован — раньше истёк: пустой сертификат не «сгорел». */
export function computeStatus(
  c: Pick<Certificate, "cancelledAt" | "balance" | "expiresOn" | "redeemed">,
  today: string,
): Status {
  if (c.cancelledAt) return "cancelled";
  if (c.balance <= 0) return "used";
  if (today > c.expiresOn) return "expired";
  if (c.redeemed > 0) return "partial";
  return "active";
}

/** Действует: можно списывать. */
export function isUsable(status: Status): boolean {
  return status === "active" || status === "partial";
}

const SELECT_CERT = `
SELECT c.*, COALESCE(r.redeemed, 0) AS redeemed
FROM certificates c
LEFT JOIN (
  SELECT certificate_id,
         SUM(CASE kind WHEN 'redeem' THEN amount WHEN 'reversal' THEN -amount ELSE 0 END) AS redeemed
  FROM operations GROUP BY certificate_id
) r ON r.certificate_id = c.id`;

const str = (v: SqlValue | undefined) => (v == null ? null : String(v));

function toCertificate(row: Row, today: string): Certificate {
  const nominal = Number(row.nominal);
  const redeemed = Number(row.redeemed ?? 0);
  const base = {
    id: Number(row.id),
    code: String(row.code),
    token: String(row.token),
    design: String(row.design),
    nominal,
    showAmount: Number(row.show_amount) === 1,
    recipient: str(row.recipient),
    sender: str(row.sender),
    wish: str(row.wish),
    buyer: str(row.buyer),
    issuedAt: String(row.issued_at),
    expiresOn: String(row.expires_on),
    deliverAt: str(row.deliver_at),
    deliveredAt: str(row.delivered_at),
    cancelledAt: str(row.cancelled_at),
    cancelReason: str(row.cancel_reason),
    expiryRemindedOn: str(row.expiry_reminded_on),
    createdBy: Number(row.created_by),
    version: Number(row.version),
    redeemed,
    balance: nominal - redeemed,
  };
  return { ...base, status: computeStatus(base, today) };
}

export function getById(db: Db, id: number, now = new Date()) {
  const row = db.prepare(`${SELECT_CERT} WHERE c.id = ?`).get(id);
  return row ? toCertificate(row, mskDate(now)) : null;
}

export function getByCode(db: Db, code: string, now = new Date()) {
  const normalized = normalizeCode(code);
  if (!normalized) return null;
  const row = db.prepare(`${SELECT_CERT} WHERE c.code = ?`).get(normalized);
  return row ? toCertificate(row, mskDate(now)) : null;
}

export function getByToken(db: Db, token: string, now = new Date()) {
  if (!/^[A-Za-z0-9]{10,64}$/.test(token)) return null;
  const row = db.prepare(`${SELECT_CERT} WHERE c.token = ?`).get(token);
  return row ? toCertificate(row, mskDate(now)) : null;
}

/** Все сертификаты, новые сверху. Их сотни, а не миллионы — фильтруем в коде. */
export function listAll(db: Db, now = new Date()): Certificate[] {
  const today = mskDate(now);
  return db
    .prepare(`${SELECT_CERT} ORDER BY c.issued_at DESC, c.id DESC`)
    .all()
    .map((row) => toCertificate(row, today));
}

export function operationsOf(db: Db, certificateId: number): Operation[] {
  const rows = db
    .prepare(
      `SELECT o.*, EXISTS(SELECT 1 FROM operations x WHERE x.kind = 'reversal' AND x.ref_id = o.id) AS reversed
       FROM operations o WHERE o.certificate_id = ? ORDER BY o.created_at, o.id`,
    )
    .all(certificateId);
  return rows.map((row) => ({
    id: Number(row.id),
    certificateId: Number(row.certificate_id),
    kind: String(row.kind) as OperationKind,
    amount: row.amount == null ? null : Number(row.amount),
    note: str(row.note),
    refId: row.ref_id == null ? null : Number(row.ref_id),
    createdAt: String(row.created_at),
    createdBy: Number(row.created_by),
    reversed: Number(row.reversed) === 1,
  }));
}

// ── Поиск и списки ─────────────────────────────────────────────────────

const fold = (s: string) => s.toLowerCase().replace(/ё/g, "е");

/**
 * Поиск по коду (целиком или кусок) и по тексту: кому, от кого, покупатель,
 * пожелание. Регистр и «ё» не важны.
 */
export function search(db: Db, query: string, now = new Date()): Certificate[] {
  const all = listAll(db, now);
  const code = normalizeCode(query);
  if (code) {
    const exact = all.filter((c) => c.code === code);
    if (exact.length) return exact;
  }
  const q = fold(query.trim());
  if (!q) return [];
  const codeQuery = q.toUpperCase().replace(/[\s-]/g, "");
  // Телефон в любом виде: «8 999 123-45-67» найдёт «+7 (999) 1234567».
  let phone = /^[\d\s()+\-]+$/.test(q) ? q.replace(/\D/g, "") : "";
  if (phone.length === 11 && /^[78]/.test(phone)) phone = phone.slice(1);
  const digits = (s: string) => s.replace(/\D/g, "");
  return all.filter(
    (c) =>
      (codeQuery.length >= 3 && c.code.replace("-", "").includes(codeQuery)) ||
      (phone.length >= 5 &&
        c.buyer != null &&
        digits(c.buyer).includes(phone)) ||
      [c.recipient, c.sender, c.buyer, c.wish].some(
        (field) => field != null && fold(field).includes(q),
      ),
  );
}

export type ListFilter =
  | "active"
  | "expiring"
  | "scheduled"
  | "used"
  | "expired"
  | "cancelled"
  | "all";

export const FILTER_LABEL: Record<ListFilter, string> = {
  active: "Действующие",
  expiring: "Истекают за 30 дней",
  scheduled: "Ждут доставки",
  used: "Использованные",
  expired: "Истёкшие",
  cancelled: "Аннулированные",
  all: "Все",
};

export const EXPIRING_DAYS = 30;

export function applyFilter(
  list: Certificate[],
  filter: ListFilter,
  now = new Date(),
): Certificate[] {
  const today = mskDate(now);
  const soon = addDays(today, EXPIRING_DAYS);
  switch (filter) {
    case "active":
      return list.filter((c) => isUsable(c.status));
    case "expiring":
      return list
        .filter((c) => isUsable(c.status) && c.expiresOn <= soon)
        .sort((a, b) => a.expiresOn.localeCompare(b.expiresOn));
    case "scheduled":
      return list
        .filter((c) => c.deliverAt && !c.deliveredAt && !c.cancelledAt)
        .sort((a, b) => (a.deliverAt ?? "").localeCompare(b.deliverAt ?? ""));
    case "used":
      return list.filter((c) => c.status === "used");
    case "expired":
      return list.filter((c) => c.status === "expired");
    case "cancelled":
      return list.filter((c) => c.status === "cancelled");
    case "all":
      return list;
  }
}

// ── Выпуск ─────────────────────────────────────────────────────────────

export type NewCertificate = {
  design: string;
  nominal: number;
  showAmount: boolean;
  recipient: string | null;
  sender: string | null;
  wish: string | null;
  buyer: string | null;
  deliverAt: string | null;
  createdBy: number;
};

function randomCode(): string {
  let body = "";
  for (let i = 0; i < CODE_LENGTH; i++)
    body += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return CODE_PREFIX + body;
}

const TOKEN_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** Секрет ссылки на страницу сертификата: 18 знаков ≈ 107 бит, не подобрать. */
function randomToken(): string {
  const bytes = randomBytes(18);
  let token = "";
  for (const byte of bytes) token += TOKEN_ALPHABET[byte % 62];
  return token;
}

export function createCertificate(
  db: Db,
  input: NewCertificate,
  now = new Date(),
): Certificate {
  const id = transaction(db, () => {
    const exists = db.prepare("SELECT 1 FROM certificates WHERE code = ?");
    let code = randomCode();
    while (exists.get(code)) code = randomCode();
    const issuedAt = now.toISOString();
    const expiresOn = addMonths(mskDate(now), VALIDITY_MONTHS);
    const res = db
      .prepare(
        `INSERT INTO certificates
         (code, token, design, nominal, show_amount, recipient, sender, wish, buyer,
          issued_at, expires_on, deliver_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        code,
        randomToken(),
        input.design,
        input.nominal,
        input.showAmount ? 1 : 0,
        input.recipient,
        input.sender,
        input.wish,
        input.buyer,
        issuedAt,
        expiresOn,
        input.deliverAt,
        input.createdBy,
      );
    const certId = Number(res.lastInsertRowid);
    addOperation(
      db,
      certId,
      "issue",
      input.nominal,
      null,
      null,
      input.createdBy,
      now,
    );
    return certId;
  });
  return getById(db, id, now) as Certificate;
}

function addOperation(
  db: Db,
  certificateId: number,
  kind: OperationKind,
  amount: number | null,
  note: string | null,
  refId: number | null,
  by: number,
  now: Date,
): number {
  const res = db
    .prepare(
      `INSERT INTO operations (certificate_id, kind, amount, note, ref_id, created_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(certificateId, kind, amount, note, refId, now.toISOString(), by);
  return Number(res.lastInsertRowid);
}

// ── Операции ───────────────────────────────────────────────────────────

/** Ошибка, которую можно показать человеку как есть. */
export class CertError extends Error {}

function mustGet(db: Db, id: number, now: Date): Certificate {
  const cert = getById(db, id, now);
  if (!cert) throw new CertError("Сертификат не найден.");
  return cert;
}

export function redeem(
  db: Db,
  id: number,
  amount: number,
  note: string | null,
  by: number,
  now = new Date(),
): Certificate {
  return transaction(db, () => {
    const cert = mustGet(db, id, now);
    if (!isUsable(cert.status))
      throw new CertError(
        `Списать нельзя: сертификат ${STATUS_LABEL[cert.status].toLowerCase()}.` +
          (cert.status === "expired" ? " Сначала продлите срок." : ""),
      );
    if (!Number.isInteger(amount) || amount <= 0)
      throw new CertError("Сумма списания — целое число рублей больше нуля.");
    if (amount > cert.balance)
      throw new CertError(
        `На сертификате осталось ${formatRub(cert.balance)} ₽ — больше списать нельзя.`,
      );
    addOperation(db, id, "redeem", amount, note, null, by, now);
    return mustGet(db, id, now);
  });
}

/** Отменить списание: сумма возвращается на сертификат, история остаётся. */
export function reverseRedemption(
  db: Db,
  operationId: number,
  by: number,
  now = new Date(),
): Certificate {
  return transaction(db, () => {
    const op = db
      .prepare("SELECT * FROM operations WHERE id = ?")
      .get(operationId);
    if (!op || op.kind !== "redeem")
      throw new CertError("Такого списания нет.");
    const done = db
      .prepare(
        "SELECT 1 FROM operations WHERE kind = 'reversal' AND ref_id = ?",
      )
      .get(operationId);
    if (done) throw new CertError("Это списание уже отменено.");
    const certId = Number(op.certificate_id);
    if (mustGet(db, certId, now).cancelledAt)
      throw new CertError("Сертификат аннулирован — сначала верните его.");
    addOperation(
      db,
      certId,
      "reversal",
      Number(op.amount),
      null,
      operationId,
      by,
      now,
    );
    return mustGet(db, certId, now);
  });
}

/** Продлить: от конца срока, а если уже истёк — от сегодня. */
export function extend(
  db: Db,
  id: number,
  months: number,
  by: number,
  now = new Date(),
): Certificate {
  return transaction(db, () => {
    const cert = mustGet(db, id, now);
    if (cert.cancelledAt)
      throw new CertError("Сертификат аннулирован — сначала верните его.");
    if (!Number.isInteger(months) || months < 1 || months > 24)
      throw new CertError("Продлить можно на 1–24 месяца.");
    const today = mskDate(now);
    const from = cert.expiresOn < today ? today : cert.expiresOn;
    const next = addMonths(from, months);
    db.prepare(
      "UPDATE certificates SET expires_on = ?, expiry_reminded_on = NULL, version = version + 1 WHERE id = ?",
    ).run(next, id);
    addOperation(
      db,
      id,
      "extend",
      null,
      `${formatDateShort(cert.expiresOn)} → ${formatDateShort(next)}`,
      null,
      by,
      now,
    );
    return mustGet(db, id, now);
  });
}

export function cancel(
  db: Db,
  id: number,
  reason: string | null,
  by: number,
  now = new Date(),
): Certificate {
  return transaction(db, () => {
    const cert = mustGet(db, id, now);
    if (cert.cancelledAt) throw new CertError("Сертификат уже аннулирован.");
    db.prepare(
      "UPDATE certificates SET cancelled_at = ?, cancel_reason = ? WHERE id = ?",
    ).run(now.toISOString(), reason, id);
    addOperation(db, id, "cancel", null, reason, null, by, now);
    return mustGet(db, id, now);
  });
}

export function restore(
  db: Db,
  id: number,
  by: number,
  now = new Date(),
): Certificate {
  return transaction(db, () => {
    const cert = mustGet(db, id, now);
    if (!cert.cancelledAt) throw new CertError("Сертификат не аннулирован.");
    db.prepare(
      "UPDATE certificates SET cancelled_at = NULL, cancel_reason = NULL WHERE id = ?",
    ).run(id);
    addOperation(db, id, "restore", null, null, null, by, now);
    return mustGet(db, id, now);
  });
}

export type EditableField =
  | "design"
  | "nominal"
  | "showAmount"
  | "recipient"
  | "sender"
  | "wish"
  | "buyer"
  | "deliverAt";

const COLUMN: Record<EditableField, string> = {
  design: "design",
  nominal: "nominal",
  showAmount: "show_amount",
  recipient: "recipient",
  sender: "sender",
  wish: "wish",
  buyer: "buyer",
  deliverAt: "deliver_at",
};

export const FIELD_LABEL: Record<EditableField, string> = {
  design: "Дизайн",
  nominal: "Номинал",
  showAmount: "Сумма на картинке",
  recipient: "Кому",
  sender: "От кого",
  wish: "Пожелание",
  buyer: "Покупатель",
  deliverAt: "Доставка",
};

/** Поля, которые видны на картинке: их правка — новая версия картинки. */
const VISUAL: ReadonlySet<EditableField> = new Set([
  "design",
  "nominal",
  "showAmount",
  "recipient",
  "sender",
  "wish",
]);

/**
 * Исправить выпущенный сертификат (опечатка в имени и т. п.). Код и ссылка
 * остаются прежними. Номинал меняется, только пока ничего не списано.
 */
export function editField(
  db: Db,
  id: number,
  field: EditableField,
  value: string | number | boolean | null,
  by: number,
  now = new Date(),
): Certificate {
  return transaction(db, () => {
    const cert = mustGet(db, id, now);
    if (field === "nominal") {
      if (cert.redeemed > 0)
        throw new CertError(
          "Номинал нельзя менять после списаний. Аннулируйте и выпустите новый.",
        );
      if (typeof value !== "number" || !Number.isInteger(value) || value <= 0)
        throw new CertError("Номинал — целое число рублей.");
    }
    if (field === "deliverAt" && cert.deliveredAt)
      throw new CertError("Сертификат уже доставлен — время не изменить.");
    const old = cert[field];
    const sqlValue =
      typeof value === "boolean" ? (value ? 1 : 0) : (value ?? null);
    db.prepare(
      `UPDATE certificates SET ${COLUMN[field]} = ?${VISUAL.has(field) ? ", version = version + 1" : ""} WHERE id = ?`,
    ).run(sqlValue, id);
    const show = (v: unknown) =>
      v === null || v === undefined || v === ""
        ? "—"
        : typeof v === "boolean"
          ? v
            ? "да"
            : "нет"
          : `«${String(v)}»`;
    const amount =
      field === "nominal" && typeof value === "number" ? value : null;
    addOperation(
      db,
      id,
      "edit",
      amount,
      `${FIELD_LABEL[field]}: ${show(old)} → ${show(value)}`,
      null,
      by,
      now,
    );
    return mustGet(db, id, now);
  });
}

// ── Доставка и напоминания ─────────────────────────────────────────────

export function dueDeliveries(db: Db, now = new Date()): Certificate[] {
  const today = mskDate(now);
  return db
    .prepare(
      `${SELECT_CERT} WHERE c.deliver_at IS NOT NULL AND c.delivered_at IS NULL
       AND c.cancelled_at IS NULL AND c.deliver_at <= ? ORDER BY c.deliver_at`,
    )
    .all(now.toISOString())
    .map((row) => toCertificate(row, today));
}

export function markDelivered(db: Db, id: number, now = new Date()) {
  db.prepare("UPDATE certificates SET delivered_at = ? WHERE id = ?").run(
    now.toISOString(),
    id,
  );
}

export const REMIND_DAYS = 14;

/** Истекают в ближайшие 14 дней, с остатком, о них ещё не напоминали. */
export function expiringToRemind(db: Db, now = new Date()): Certificate[] {
  const today = mskDate(now);
  const limit = addDays(today, REMIND_DAYS);
  return listAll(db, now).filter(
    (c) =>
      isUsable(c.status) &&
      c.expiresOn <= limit &&
      !c.expiryRemindedOn &&
      !(c.deliverAt && !c.deliveredAt),
  );
}

export function markReminded(db: Db, id: number, now = new Date()) {
  db.prepare("UPDATE certificates SET expiry_reminded_on = ? WHERE id = ?").run(
    mskDate(now),
    id,
  );
}

// ── Итоги ──────────────────────────────────────────────────────────────

export type MonthStats = {
  month: string;
  sold: number;
  soldSum: number;
  redeemedSum: number;
};

export type Stats = {
  activeCount: number;
  activeBalance: number;
  expiringCount: number;
  expiringBalance: number;
  scheduledCount: number;
  totalCount: number;
  totalSum: number;
  totalRedeemed: number;
  /** Сгорело: остаток истёкших сертификатов. */
  burnedSum: number;
  months: MonthStats[];
};

export function stats(db: Db, now = new Date()): Stats {
  const list = listAll(db, now);
  const usable = list.filter((c) => isUsable(c.status));
  const expiring = applyFilter(list, "expiring", now);
  const notCancelled = list.filter((c) => !c.cancelledAt);

  const months = new Map<string, MonthStats>();
  const month = (key: string) => {
    let m = months.get(key);
    if (!m) {
      m = { month: key, sold: 0, soldSum: 0, redeemedSum: 0 };
      months.set(key, m);
    }
    return m;
  };
  for (const c of notCancelled) {
    const m = month(mskDate(new Date(c.issuedAt)).slice(0, 7));
    m.sold += 1;
    m.soldSum += c.nominal;
  }
  const ops = db
    .prepare(
      `SELECT o.kind, o.amount, o.created_at FROM operations o
       JOIN certificates c ON c.id = o.certificate_id
       WHERE o.kind IN ('redeem', 'reversal') AND c.cancelled_at IS NULL`,
    )
    .all();
  for (const op of ops) {
    const m = month(mskDate(new Date(String(op.created_at))).slice(0, 7));
    m.redeemedSum += (op.kind === "redeem" ? 1 : -1) * Number(op.amount);
  }

  return {
    activeCount: usable.length,
    activeBalance: usable.reduce((s, c) => s + c.balance, 0),
    expiringCount: expiring.length,
    expiringBalance: expiring.reduce((s, c) => s + c.balance, 0),
    scheduledCount: applyFilter(list, "scheduled", now).length,
    totalCount: notCancelled.length,
    totalSum: notCancelled.reduce((s, c) => s + c.nominal, 0),
    totalRedeemed: notCancelled.reduce((s, c) => s + c.redeemed, 0),
    burnedSum: list
      .filter((c) => c.status === "expired")
      .reduce((s, c) => s + c.balance, 0),
    months: [...months.values()].sort((a, b) => b.month.localeCompare(a.month)),
  };
}

// ── Черновики бота и служебные ключи ───────────────────────────────────

export function getDraft<T>(db: Db, userId: number): T | null {
  const row = db
    .prepare("SELECT data FROM drafts WHERE user_id = ?")
    .get(userId);
  return row ? (JSON.parse(String(row.data)) as T) : null;
}

export function setDraft(
  db: Db,
  userId: number,
  data: unknown,
  now = new Date(),
) {
  db.prepare(
    `INSERT INTO drafts (user_id, data, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
  ).run(userId, JSON.stringify(data), now.toISOString());
}

export function clearDraft(db: Db, userId: number) {
  db.prepare("DELETE FROM drafts WHERE user_id = ?").run(userId);
}

export function getMeta(db: Db, key: string): string | null {
  const row = db.prepare("SELECT value FROM meta WHERE key = ?").get(key);
  return row ? String(row.value) : null;
}

export function setMeta(db: Db, key: string, value: string) {
  db.prepare(
    `INSERT INTO meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(key, value);
}

/** Копия базы одним файлом — безопасно при работающей базе (VACUUM INTO). */
export function backupTo(db: Db, file: string) {
  mkdirSync(dirname(file), { recursive: true });
  db.prepare("VACUUM INTO ?").run(file);
}
