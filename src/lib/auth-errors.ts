/** Traduz mensagens de erro do Supabase Auth para o usuário (pt-BR). */
export function friendlyAuthError(message: string | undefined | null): string {
  const m = message ?? "";
  if (/invalid login credentials/i.test(m)) return "E-mail ou senha incorretos.";
  if (/email not confirmed/i.test(m)) return "Este e-mail ainda não foi confirmado.";
  if (/failed to fetch|fetch failed|network|load failed|err_name_not_resolved/i.test(m)) {
    return "Não foi possível falar com o servidor. Verifique a internet; se continuar, o banco de dados pode estar pausado.";
  }
  if (/rate limit|too many|security purposes/i.test(m)) return "Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.";
  if (/should be different|same as the old|same password/i.test(m)) return "A nova senha precisa ser diferente da atual.";
  if (/password should|weak password|at least/i.test(m)) return "Senha fraca: use pelo menos 8 caracteres, misturando letras e números.";
  if (/reauthenticat|recent login/i.test(m)) return "Por segurança, saia e entre de novo antes de trocar a senha.";
  if (/expired|invalid.*(token|link|otp)/i.test(m)) return "Este link expirou ou já foi usado. Peça um novo.";
  return m || "Algo deu errado. Tente de novo.";
}
