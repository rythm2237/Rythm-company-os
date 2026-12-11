export function isW24Preview(environment: NodeJS.ProcessEnv = process.env) {
  return environment.VERCEL_ENV === "preview"
    && environment.VERCEL_GIT_COMMIT_REF === "qa/w24-staging-capacity"
    && environment.NEXT_PUBLIC_SUPABASE_URL === "https://viqjdgohtxqkrdgwtull.supabase.co"
    && !environment.OPENAI_API_KEY?.trim();
}
