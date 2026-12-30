import { ChevronRight, LockKeyhole } from 'lucide-react';

export default function LiveMapLogin({ onLogin }: { onLogin: () => void }) {
  return (
    <button type="button" className="hu22-live-login" onClick={onLogin} aria-haspopup="dialog">
      <LockKeyhole size={17} aria-hidden />
      Canlı araçları gör
      <span>Giriş yap <ChevronRight size={16} aria-hidden /></span>
    </button>
  );
}
