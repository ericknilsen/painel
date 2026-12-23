// Tema claro ou escuro. Segue o aparelho até a pessoa escolher; a escolha fica neste navegador.
// Carregado no <head>, para a página já abrir na cor certa.
const Tema = {
  aparelho: matchMedia('(prefers-color-scheme: dark)'),
  atual: () => localStorage.getItem('tema') || (Tema.aparelho.matches ? 'escuro' : 'claro'),
  aplicar() {
    document.documentElement.dataset.tema = Tema.atual();
    const b = document.getElementById('tema');
    if (!b) return;
    b.title = t(Tema.atual() === 'escuro' ? 'Mudar para o tema claro' : 'Mudar para o tema escuro');
    b.setAttribute('aria-label', b.title);
  },
  trocar() {
    localStorage.setItem('tema', Tema.atual() === 'escuro' ? 'claro' : 'escuro');
    Tema.aplicar();
  },
};
Tema.aplicar();
Tema.aparelho.addEventListener('change', Tema.aplicar);
