import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { LOCALE_COOKIE, normalizeLocale } from "./config";

export default getRequestConfig(async () => {
  const cookieStore = await cookies();
  const headerStore = await headers();

  const fromCookie = cookieStore.get(LOCALE_COOKIE)?.value;
  const fromHeader = headerStore.get("accept-language")?.split(",")[0];
  const locale = normalizeLocale(fromCookie ?? fromHeader);

  return {
    locale,
    messages: (await import(`../messages/${locale}.json`)).default,
  };
});
