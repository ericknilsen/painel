// Identificadores, não senhas: sozinhos não dão acesso a nada.
const CONFIG = {
  cliente: '440554771447-iet5psidmsipot0lorlnbfe357qu0v7g.apps.googleusercontent.com', // ID do cliente OAuth, termina em .apps.googleusercontent.com
  // Uma carteira por pessoa, na mesma ordem da aba Aggregate dos gastos. O painel abre a primeira que a conta do Google consegue ler.
  // `historico` é a planilha das fotos mensais; sem ela, o painel não mostra a evolução.
  carteiras: [
    { planilha: '1q03iUk5iZyJUJGr73kox8D-0GAZsy4899Oyk8pxtZI4', historico: '1bwxnIvRYlQl1iENmaU-U4BTy1OYKCOscsI1LBO8Cg78' },
    { planilha: '1adRsdatX0iYpMFrWN7nDMEaKDVhsgsr98HPXHYtLxXY' },
  ],
  gastos: '1u_eTSrhJIILvUnUsG3HdtqRZXnDybReUHZAtTehadZw', // gastos da casa, em outra planilha
};
