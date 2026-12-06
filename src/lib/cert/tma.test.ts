// @vitest-environment node
import { describe, expect, it } from "vitest";
import { signInitData, validateInitData } from "./tma";

const TOKEN = "123456:TEST-token";
const NOW = 1_800_000_000_000;
const fields = {
  auth_date: String(NOW / 1000 - 60),
  query_id: "AAE",
  user: JSON.stringify({ id: 8375443421, first_name: "Лина" }),
  signature: "abc",
};

describe("вход в мини-приложение", () => {
  it("подпись Telegram принимается", () => {
    expect(validateInitData(signInitData(fields, TOKEN), TOKEN, NOW)).toEqual({
      id: 8375443421,
      firstName: "Лина",
    });
  });

  it("подделка, чужой токен и старая подпись — нет", () => {
    const signed = signInitData(fields, TOKEN);
    const forged = signed.replace("8375443421", "525241232");
    expect(validateInitData(forged, TOKEN, NOW)).toBeNull();
    expect(validateInitData(signed, "654321:OTHER", NOW)).toBeNull();
    expect(validateInitData(signed, TOKEN, NOW + 2 * 86_400_000)).toBeNull();
    expect(validateInitData("", TOKEN, NOW)).toBeNull();
    expect(validateInitData("user=x&hash=zz", TOKEN, NOW)).toBeNull();
  });
});
