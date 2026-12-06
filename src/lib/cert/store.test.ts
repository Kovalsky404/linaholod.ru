// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import {
  CertError,
  applyFilter,
  cancel,
  createCertificate,
  dueDeliveries,
  editField,
  expiringToRemind,
  extend,
  getByCode,
  getByToken,
  listAll,
  markReminded,
  openDb,
  operationsOf,
  redeem,
  restore,
  reverseRedemption,
  search,
  stats,
  type Db,
  type NewCertificate,
} from "./store";

const LINA = 8375443421;
const DAY0 = new Date("2026-12-06T09:00:00Z");

const base: NewCertificate = {
  design: "sky",
  nominal: 30000,
  showAmount: true,
  recipient: "Для Анны",
  sender: "от Максима",
  wish: "Пусть каждый образ радует",
  buyer: "Мария, +7 999 123-45-67",
  deliverAt: null,
  createdBy: LINA,
};

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
});

describe("выпуск", () => {
  it("код, ссылка, срок 6 месяцев, операция выпуска", () => {
    const c = createCertificate(db, base, DAY0);
    expect(c.code).toMatch(/^LH-[2-9A-HJ-NP-Z]{5}$/);
    expect(c.token).toMatch(/^[A-Za-z0-9]{18}$/);
    expect(c.expiresOn).toBe("2027-06-06");
    expect(c.balance).toBe(30000);
    expect(c.status).toBe("active");
    expect(operationsOf(db, c.id).map((o) => o.kind)).toEqual(["issue"]);
    expect(getByToken(db, c.token)?.id).toBe(c.id);
    expect(getByCode(db, c.code.toLowerCase())?.id).toBe(c.id);
  });

  it("коды не повторяются", () => {
    const codes = new Set(
      Array.from({ length: 200 }, () => createCertificate(db, base, DAY0).code),
    );
    expect(codes.size).toBe(200);
  });
});

describe("списания", () => {
  it("частичное, полное, больше остатка — нельзя", () => {
    const c = createCertificate(db, base, DAY0);
    const after = redeem(db, c.id, 15000, "разбор гардероба", LINA, DAY0);
    expect(after.balance).toBe(15000);
    expect(after.status).toBe("partial");
    expect(() => redeem(db, c.id, 15001, null, LINA, DAY0)).toThrow(CertError);
    const used = redeem(db, c.id, 15000, null, LINA, DAY0);
    expect(used.balance).toBe(0);
    expect(used.status).toBe("used");
    expect(() => redeem(db, c.id, 1, null, LINA, DAY0)).toThrow(/использован/);
  });

  it("отмена списания возвращает сумму, дважды — нельзя", () => {
    const c = createCertificate(db, base, DAY0);
    redeem(db, c.id, 10000, null, LINA, DAY0);
    const op = operationsOf(db, c.id).find((o) => o.kind === "redeem")!;
    const back = reverseRedemption(db, op.id, LINA, DAY0);
    expect(back.balance).toBe(30000);
    expect(back.status).toBe("active");
    expect(operationsOf(db, c.id).find((o) => o.id === op.id)?.reversed).toBe(
      true,
    );
    expect(() => reverseRedemption(db, op.id, LINA, DAY0)).toThrow(
      /уже отменено/,
    );
  });

  it("истёкший не списывается, продление — от сегодня", () => {
    const c = createCertificate(db, base, DAY0);
    const later = new Date("2027-07-01T09:00:00Z");
    expect(getByCode(db, c.code, later)?.status).toBe("expired");
    expect(() => redeem(db, c.id, 100, null, LINA, later)).toThrow(
      /Сначала продлите/,
    );
    const ext = extend(db, c.id, 3, LINA, later);
    expect(ext.expiresOn).toBe("2027-10-01");
    expect(ext.status).toBe("active");
  });

  it("продление действующего — от конца срока", () => {
    const c = createCertificate(db, base, DAY0);
    expect(extend(db, c.id, 1, LINA, DAY0).expiresOn).toBe("2027-07-06");
  });
});

describe("аннулирование и правка", () => {
  it("аннулирован → не списывается → возвращён", () => {
    const c = createCertificate(db, base, DAY0);
    expect(cancel(db, c.id, "возврат денег", LINA, DAY0).status).toBe(
      "cancelled",
    );
    expect(() => redeem(db, c.id, 100, null, LINA, DAY0)).toThrow(CertError);
    expect(restore(db, c.id, LINA, DAY0).status).toBe("active");
  });

  it("правка видимого поля поднимает версию картинки", () => {
    const c = createCertificate(db, base, DAY0);
    const edited = editField(db, c.id, "recipient", "Для Анечки", LINA, DAY0);
    expect(edited.recipient).toBe("Для Анечки");
    expect(edited.version).toBe(c.version + 1);
    const buyer = editField(db, c.id, "buyer", "Мария", LINA, DAY0);
    expect(buyer.version).toBe(edited.version);
    const note = operationsOf(db, c.id).find((o) => o.kind === "edit")?.note;
    expect(note).toBe("Кому: «Для Анны» → «Для Анечки»");
  });

  it("номинал не меняется после списаний", () => {
    const c = createCertificate(db, base, DAY0);
    expect(editField(db, c.id, "nominal", 25000, LINA, DAY0).balance).toBe(
      25000,
    );
    redeem(db, c.id, 1000, null, LINA, DAY0);
    expect(() => editField(db, c.id, "nominal", 40000, LINA, DAY0)).toThrow(
      /после списаний/,
    );
  });
});

describe("поиск, списки, итоги", () => {
  it("ищет по коду в русской раскладке и по имени без учёта ё", () => {
    const a = createCertificate(db, base, DAY0);
    createCertificate(
      db,
      { ...base, recipient: "Для Алёны", buyer: "Пётр, @petr" },
      DAY0,
    );
    expect(
      search(db, a.code.replace("LH-", "").toLowerCase()).map((c) => c.id),
    ).toEqual([a.id]);
    expect(search(db, "алены")).toHaveLength(1);
    expect(search(db, "@petr")).toHaveLength(1);
    expect(search(db, "123-45")).toHaveLength(1);
    expect(search(db, "8 999 123 45 67").map((c) => c.id)).toEqual([a.id]);
    expect(search(db, "никого")).toHaveLength(0);
  });

  it("фильтры и итоги", () => {
    const a = createCertificate(db, base, DAY0);
    const b = createCertificate(db, { ...base, nominal: 10000 }, DAY0);
    const c = createCertificate(db, { ...base, nominal: 5000 }, DAY0);
    redeem(db, a.id, 30000, null, LINA, DAY0);
    redeem(db, b.id, 4000, null, LINA, DAY0);
    cancel(db, c.id, null, LINA, DAY0);
    const all = listAll(db, DAY0);
    expect(applyFilter(all, "active", DAY0).map((x) => x.id)).toEqual([b.id]);
    expect(applyFilter(all, "used", DAY0)).toHaveLength(1);
    expect(applyFilter(all, "cancelled", DAY0)).toHaveLength(1);
    const s = stats(db, DAY0);
    expect(s.activeCount).toBe(1);
    expect(s.activeBalance).toBe(6000);
    expect(s.totalCount).toBe(2);
    expect(s.totalSum).toBe(40000);
    expect(s.totalRedeemed).toBe(34000);
    expect(s.months[0]).toMatchObject({
      month: "2026-12",
      sold: 2,
      soldSum: 40000,
      redeemedSum: 34000,
    });
  });

  it("доставка ко времени и напоминание об истечении", () => {
    const at = "2026-12-31T15:00:00.000Z";
    const c = createCertificate(db, { ...base, deliverAt: at }, DAY0);
    expect(dueDeliveries(db, DAY0)).toHaveLength(0);
    expect(dueDeliveries(db, new Date(at)).map((x) => x.id)).toEqual([c.id]);

    const d = createCertificate(db, base, DAY0);
    const soon = new Date("2027-05-25T09:00:00Z"); // за 12 дней до 06.06.2027
    // c ещё не доставлен — о нём не напоминаем
    expect(expiringToRemind(db, soon).map((x) => x.id)).toEqual([d.id]);
    markReminded(db, d.id, soon);
    expect(expiringToRemind(db, soon)).toHaveLength(0);
  });
});
