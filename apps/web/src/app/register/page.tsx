import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { getCurrentUser, getEnabledOAuthProviders, isSignupAllowed } from "@/server/auth";
import { getEnabledSsoLoginButtons } from "@/server/oidc";

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  const user = await getCurrentUser();
  if (user) {
    redirect("/");
  }
  const signupAllowed = await isSignupAllowed();
  const oauthProviders = getEnabledOAuthProviders();
  const ssoProviders = await getEnabledSsoLoginButtons();
  return (
    <AuthForm
      mode="register"
      signupAllowed={signupAllowed}
      oauthProviders={oauthProviders}
      ssoProviders={ssoProviders}
    />
  );
}
