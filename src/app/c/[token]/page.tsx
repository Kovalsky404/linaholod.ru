import type { Metadata } from "next";
import localFont from "next/font/local";
import Link from "next/link";
import { notFound } from "next/navigation";
import { contactMessageUrl, publicUrl } from "@/lib/cert/config";
import { formatDateLong } from "@/lib/cert/dates";
import {
  getByToken,
  getDb,
  isUsable,
  type Certificate,
} from "@/lib/cert/store";
import { CERTIFICATE_TERMS } from "@/lib/cert/terms";
import { formatRub } from "@/lib/cert/text";
import { CTA } from "@/lib/site-config";

/**
 * Страница сертификата у получателя: /c/<секрет>.
 *
 * Открытка с именем и пожеланием, остаток и срок, кнопка «Записаться» (в
 * Telegram стилиста уже набран номер сертификата) и условия. Адрес не
 * угадать (18 случайных знаков), страница не индексируется.
 *
 * Если сумму решили не показывать — её нет и здесь: ни номинала, ни остатка.
 */

export const dynamic = "force-dynamic";

const cormorant = localFont({
  src: [
    {
      path: "../../../assets/fonts/cormorant-garamond-500-italic.woff",
      weight: "500",
      style: "italic",
    },
    {
      path: "../../../assets/fonts/cormorant-garamond-600-italic.woff",
      weight: "600",
      style: "italic",
    },
  ],
  variable: "--font-cormorant",
  display: "swap",
});

type Props = { params: Promise<{ token: string }> };

function load(token: string): Certificate | null {
  try {
    return getByToken(getDb(), token);
  } catch (error) {
    console.error("[c/token]", error);
    return null;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const cert = load(token);
  const title = "Подарочный сертификат lina H.";
  if (!cert) return { title, robots: { index: false, follow: false } };
  const image = `${publicUrl()}/c/${token}/image?v=${cert.version}`;
  const description = cert.recipient
    ? `${cert.recipient} — подарочный сертификат на услуги стилиста и аренду одежды.`
    : "Подарочный сертификат на услуги стилиста и аренду одежды.";
  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: {
      title,
      description,
      images: [{ url: image, width: 1536, height: 1024 }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image],
    },
  };
}

function statusNote(cert: Certificate): string | null {
  switch (cert.status) {
    case "cancelled":
      return "Сертификат аннулирован.";
    case "used":
      return "Сертификат использован полностью. Спасибо, что выбрали lina H.!";
    case "expired":
      return `Срок действия закончился ${formatDateLong(cert.expiresOn)}. Если остались вопросы — напишите стилисту.`;
    default:
      return null;
  }
}

export default async function CertificatePage({ params }: Props) {
  const { token } = await params;
  const cert = load(token);
  if (!cert) notFound();

  const usable = isUsable(cert.status);
  const note = statusNote(cert);
  const imageUrl = `/c/${token}/image?v=${cert.version}`;
  const rub = (n: number) => `${formatRub(n)} ₽`;

  return (
    <main className={`${cormorant.variable} bg-surface min-h-svh`}>
      <div className="mx-auto flex w-full max-w-3xl flex-col px-5 pt-6 pb-16 sm:px-8 sm:pt-10">
        <Link
          href="/"
          className="heading-upper text-foreground self-center text-sm font-semibold tracking-[0.3em]"
        >
          lina H.
        </Link>

        {/* eslint-disable-next-line @next/next/no-img-element -- картинку отдаёт наш же маршрут с кешем по версии; оптимизатор тут лишний */}
        <img
          src={imageUrl}
          width={1536}
          height={1024}
          alt={`Подарочный сертификат lina H.${cert.recipient ? ` — ${cert.recipient}` : ""}`}
          className="mt-6 aspect-[3/2] w-full rounded-[12px] bg-[#e9e6e0] object-cover shadow-[0_30px_60px_-25px_rgba(0,0,0,0.45)] sm:mt-8 sm:rounded-[16px]"
        />

        {cert.recipient || cert.wish || cert.sender ? (
          <section
            className="mt-10 text-center"
            style={{ fontFamily: "var(--font-cormorant)" }}
          >
            {cert.recipient ? (
              <h1 className="text-foreground text-4xl font-semibold italic sm:text-5xl">
                {cert.recipient}
              </h1>
            ) : null}
            {cert.wish ? (
              <p className="text-muted mx-auto mt-4 max-w-xl text-2xl leading-snug font-medium italic sm:text-[1.75rem]">
                {cert.wish}
              </p>
            ) : null}
            {cert.sender ? (
              <p className="text-gray mt-4 text-xl font-medium italic sm:text-2xl">
                {cert.sender}
              </p>
            ) : null}
          </section>
        ) : (
          <h1 className="heading-upper text-foreground mt-10 text-center text-2xl font-bold">
            Подарочный сертификат
          </h1>
        )}

        {/* Тонкие линии между ячейками — фоном сетки сквозь зазор в 1px. */}
        <dl
          className={`border-foreground/10 bg-foreground/10 mt-10 grid gap-px border-y ${cert.showAmount ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2"}`}
        >
          {cert.showAmount ? (
            <>
              <Fact label="Остаток" value={rub(cert.balance)} strong />
              <Fact label="Номинал" value={rub(cert.nominal)} />
            </>
          ) : null}
          <Fact label="Действует до" value={formatDateLong(cert.expiresOn)} />
          <Fact label="Номер" value={cert.code} mono />
        </dl>

        {note ? (
          <p className="text-muted mt-6 text-center text-base">{note}</p>
        ) : null}

        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          {usable ? (
            <a
              href={contactMessageUrl(cert.code)}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-solid h-14 px-6 text-sm font-medium sm:flex-1"
            >
              Записаться по сертификату
            </a>
          ) : (
            <a
              href={CTA.href}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-solid h-14 px-6 text-sm font-medium sm:flex-1"
            >
              Написать стилисту
            </a>
          )}
          <a
            href={`${imageUrl}&download=1`}
            className="btn-pill h-14 px-6 text-sm font-medium sm:flex-1"
          >
            Скачать открытку
          </a>
        </div>
        {usable ? (
          <p className="text-gray mt-3 text-center text-sm">
            В Telegram уже будет набран номер сертификата — останется отправить.
          </p>
        ) : null}

        <section className="mt-14">
          <h2 className="heading-upper text-foreground text-lg font-bold">
            Условия использования
          </h2>
          <ol className="mt-2">
            {CERTIFICATE_TERMS.map((term, i) => (
              <li
                key={term}
                className="border-foreground/10 flex gap-4 border-b py-4 last:border-b-0"
              >
                <span
                  aria-hidden="true"
                  className="heading-upper text-gray w-6 shrink-0 pt-0.5 text-sm"
                >
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="text-muted text-base leading-relaxed">
                  {term}
                </span>
              </li>
            ))}
          </ol>
        </section>

        <p className="text-gray mt-12 text-center text-sm">
          <Link href="/" className="underline decoration-1 underline-offset-4">
            linaholod.ru
          </Link>{" "}
          — стилист Лина Холод: консультации, разбор гардероба, шопинг и аренда
          одежды.
        </p>
      </div>
    </main>
  );
}

function Fact({
  label,
  value,
  strong,
  mono,
}: {
  label: string;
  value: string;
  strong?: boolean;
  mono?: boolean;
}) {
  return (
    <div className="bg-surface px-1 py-5 text-center">
      <dt className="heading-upper text-gray text-xs tracking-wide">{label}</dt>
      <dd
        className={`text-foreground mt-2 ${strong ? "text-xl font-semibold" : "text-base"} ${mono ? "tracking-wider" : ""}`}
      >
        {value}
      </dd>
    </div>
  );
}
