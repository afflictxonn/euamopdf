import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Evento do Chrome/Edge que permite mostrar o convite de instalação. */
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

/**
 * Botão "Instalar app". Só aparece quando o navegador permite instalar o site
 * (Chrome, Edge, Android) e some depois da instalação.
 */
export function InstallButton() {
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent>();

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setPrompt(undefined);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!prompt) return null;

  async function install() {
    if (!prompt) return;
    await prompt.prompt();
    await prompt.userChoice;
    setPrompt(undefined); // o evento só pode ser usado uma vez
  }

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={install}
      title="Instalar o EuAmoPDF neste dispositivo"
    >
      <Download /> <span className="hidden sm:inline">Instalar app</span>
    </Button>
  );
}
