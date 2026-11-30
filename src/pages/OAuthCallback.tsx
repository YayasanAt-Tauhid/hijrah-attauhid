import { useEffect, useState } from "react";
import { useNavigate, Link } from "@/lib/router-compat";
import { useAuth } from "@/contexts/AuthContext";
import AuthRecovery from "@/components/auth/AuthRecovery";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { CheckCircle2 } from "lucide-react";

type Status = "memeriksa" | "pilih" | "sukses" | "gagal";

// Akun staff selalu dibuat admin lebih dulu lewat Manajemen Pengguna, lengkap
// dengan role. Akun yang baru muncul lewat sign-in Google (tidak ada akun staff
// dengan email yang sama) dibuat oleh trigger handle_new_user dengan role NULL,
// jadi cukup diperiksa lewat role: tanpa role berarti belum didaftarkan.
// Akun tanpa role tidak langsung dikeluarkan: orang tua sering masuk lewat
// /login (pernah tersebar di flyer), jadi mereka diberi pilihan untuk lanjut
// ke verifikasi data anak di Portal. Role 'ortu' tetap baru diberikan setelah
// data anak cocok (portalOrtuCompleteGoogleSignup), bukan di sini.
// Jangan memakai umur akun (created_at) sebagai penanda: akun yang baru dibuat
// admin juga berumur beberapa menit, dan staff itu tidak boleh ikut ditolak.

export default function OAuthCallback() {
  const navigate = useNavigate();
  const { user, role, isLoading, authError, retryAuth, signOut } = useAuth();
  const [status, setStatus] = useState<Status>("memeriksa");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isLoading || authError) return;
    if (!user) {
      setStatus("gagal");
      setError("Gagal masuk dengan Google. Silakan coba lagi.");
      return;
    }

    (async () => {
      if (role === "ortu") {
        navigate("/portal", { replace: true });
        return;
      }

      if (!role) {
        setStatus("pilih");
        return;
      }

      setStatus("sukses");
      navigate("/", { replace: true });
    })().catch(() => {
      setStatus("gagal");
      setError("Gagal memeriksa akun. Silakan coba lagi.");
    });
  }, [user, role, isLoading, authError, navigate, signOut]);

  const pilihOrangTua = () => {
    navigate("/portal/oauth-callback", { replace: true });
  };

  const pilihPegawai = async () => {
    try {
      await signOut();
    } finally {
      setStatus("gagal");
      setError(
        "Akun Google ini belum terdaftar sebagai staff. Hubungi admin sekolah untuk didaftarkan lebih dulu."
      );
    }
  };

  if (authError && !isLoading) {
    return <AuthRecovery message={authError} onRetry={() => void retryAuth()} />;
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md">
        <Card className="shadow-lg">
          <CardHeader className="text-center">
            <h1 className="text-lg font-semibold text-foreground">Masuk dengan Google</h1>
          </CardHeader>
          <CardContent className="space-y-4">
            {status === "memeriksa" && (
              <div className="flex flex-col items-center gap-3 py-6 text-sm text-muted-foreground">
                <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                Memeriksa akun Anda...
              </div>
            )}

            {status === "pilih" && (
              <div className="space-y-3">
                <p className="text-center text-sm text-muted-foreground">
                  Akun Google ini belum terdaftar. Anda masuk sebagai siapa?
                </p>
                <Button
                  className="h-auto w-full whitespace-normal bg-emerald-600 py-3 text-white hover:bg-emerald-700"
                  onClick={pilihOrangTua}
                >
                  Saya orang tua / wali santri
                </Button>
                <p className="text-center text-xs text-muted-foreground">
                  Anda akan diminta mengisi data anak untuk verifikasi.
                </p>
                <Button variant="outline" className="w-full" onClick={() => void pilihPegawai()}>
                  Saya pegawai / guru
                </Button>
              </div>
            )}

            {status === "gagal" && (
              <div className="space-y-4">
                <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</div>
                <Link to="/login">
                  <Button variant="outline" className="w-full">Kembali ke Login</Button>
                </Link>
              </div>
            )}

            {status === "sukses" && (
              <div className="flex flex-col items-center gap-3 py-6 text-center">
                <CheckCircle2 className="h-12 w-12 text-primary" />
                <p className="text-sm text-muted-foreground">Berhasil masuk. Mengarahkan...</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
