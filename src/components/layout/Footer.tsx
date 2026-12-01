export default function Footer() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="border-t border-white/10 px-4 py-4 text-xs text-[#9c9cab]">
      <div className="mx-auto flex w-full max-w-[560px] items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <img className="h-5 w-5 object-contain" src="/brand/mark-sign-dark.svg" alt="" />
          <p>
            <span className="font-semibold text-[#f7f7fb]">Aplymac</span>
            <span> - Make It Yours</span>
          </p>
        </div>
        <span>© {currentYear}</span>
      </div>
    </footer>
  );
}