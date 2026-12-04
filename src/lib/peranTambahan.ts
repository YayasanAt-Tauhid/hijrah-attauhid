// Peran tambahan per akun: users_profile.peran_tambahan (hanya peran unit usaha,
// dijaga validate_user_role di basis data) melengkapi peran utama users_profile.role.

type ProfilPeran = { role: string | null; peran_tambahan?: readonly string[] | null } | null | undefined;

/** Peran akun yang diizinkan: peran utama bila cocok, selain itu peran tambahan pertama menurut urutan `allowed`. */
export function matchAllowedRole(profile: ProfilPeran, allowed: readonly string[]): string | null {
  if (!profile) return null;
  if (profile.role && allowed.includes(profile.role)) return profile.role;
  const extras = profile.peran_tambahan ?? [];
  return allowed.find((r) => extras.includes(r)) ?? null;
}
