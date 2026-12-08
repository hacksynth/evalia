import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { getCurrentUser, getEnabledOAuthProviders, isSignupAllowed } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  const user = await getCurrentUser();
  if (user) {
    redirect("/");
  }
  const signupAllowed = await isSignupAllowed();
  const oauthProviders = getEnabledOAuthProviders();
  return <AuthForm mode="register" signupAllowed={signupAllowed} oauthProviders={oauthProviders} />;
}
