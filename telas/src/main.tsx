import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { AvisoDeErroDoSistema } from "./componentes/AvisoDeErroDoSistema";
import { FalarComOSuporte } from "./componentes/FalarComOSuporte";
import "./estilo.css";
import { registrarPasso } from "./suporte";

const raiz = document.getElementById("raiz");
if (!raiz) throw new Error("Elemento #raiz não encontrado");
// No iPhone, o Safari só mostra o estado "apertado" (:active) dos botões quando a página escuta o toque.
document.addEventListener("touchstart", () => {}, { passive: true });
// Os últimos passos que o "Falar com o suporte" leva (M11-13): a navegação recarrega a página.
registrarPasso(window.location.pathname);
createRoot(raiz).render(
  <StrictMode>
    <App />
    <AvisoDeErroDoSistema />
    <FalarComOSuporte />
  </StrictMode>,
);
