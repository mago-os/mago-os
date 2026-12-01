import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { AvisoDeErroDoSistema } from "./componentes/AvisoDeErroDoSistema";
import "./estilo.css";

const raiz = document.getElementById("raiz");
if (!raiz) throw new Error("Elemento #raiz não encontrado");
// No iPhone, o Safari só mostra o estado "apertado" (:active) dos botões quando a página escuta o toque.
document.addEventListener("touchstart", () => {}, { passive: true });
createRoot(raiz).render(
  <StrictMode>
    <App />
    <AvisoDeErroDoSistema />
  </StrictMode>,
);
