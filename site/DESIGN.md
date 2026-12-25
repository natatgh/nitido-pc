---
name: Nítido PC, página do produto
colors:
  fundo: "#ecebf4"
  superficie: "#f8f7fd"
  carcaca: "#dfddeb"
  tinta: "#17142b"
  tinta-2: "#4d4872"
  linha: "#bcb7d8"
  roxo: "#4a31b8"
  dark-roxo: "#b49cff"
  acao: "#ffd166"
  acao-texto: "#17142b"
  ok: "#0d6b4c"
  alerta: "#7a5200"
  dark-fundo: "#08070f"
  dark-superficie: "#15132a"
  dark-tinta: "#f3f1ff"
---

# Design da página do produto

Feito com a skill `cara-propria`. Os tokens estão em `styles.css` e seguem os do app (`public/styles.css`).

## Mundo

- **Material:** o console de mão do app. Dele ficam o visor escuro, a letra de pixel e as teclas que afundam. O resto é superfície lisa para ler.
- **Luz:** linha de 1px. Só tecla tem sombra dura embaixo. Sem sombra difusa, brilho, gradiente ou vidro.
- **Cor com função:** amarelo é o que pode sair e a ação que tira; roxo é navegação e espaço ocupado; vermelho é o que não tem volta. Um botão amarelo por tela.
- **Terminal:** toda tarefa em andamento mostra um terminal escuro nos dois temas: texto verde, `>` em cada linha, total em amarelo e cursor piscando. Ao terminar, ele fica recolhido em Ver registro.
- **Voz:** letra de pixel (`pixel.js`, cópia de `public/pixel.js`) só em título de tela, visor e botão principal; Cascadia Mono em menu, botões, títulos de seção, rótulos, estados, números e caminhos; Segoe UI Variable só nas frases de explicação, que são para ler. Nenhuma fonte é baixada.

## Capítulos

| Capítulo | Função | Forma | Porquê |
|---|---|---|---|
| Abertura | fisgar | texto 5/12 e tela real 7/12 | a prova é a própria tela |
| Três regras | provar | uma linha dividida em três | regras que dá para conferir, não benefícios |
| Como funciona | explicar | lista numerada | é uma sequência |
| Simulação | mostrar | app que funciona na página, com quatro telas; capturas reais por link | experimentar convence mais que olhar |
| O que fica no lugar | desarmar objeção | extrato situação → resultado | o medo é perder arquivo |
| Código aberto | desarmar objeção | quadro pergunta → resposta | preço, licença e onde conferir |
| Estado da Beta | ser honesto | duas colunas iguais | conferido e pendente pesam o mesmo |
| Dúvidas e rodapé | desarmar e fechar | perguntas e rodapé | mesma cor do cabeçalho |

## Regras

- Capturas sempre da tela real, com arquivos fictícios. Nunca com dados de alguém.
- A simulação (`sim/`) repete o comportamento e os textos do app: confirma antes de mover, separa movido de recuperado, deixa o arquivo em uso e uma cópia. Se o app mudar, ela muda junto.
- Movimento: varredura e mapa uma vez ao aparecer; nada em laço fora do mascote enquanto procura. Texto não entra animado. Com movimento reduzido, tudo aparece pronto.
- Fica de fora, no app e na página: rótulo em maiúsculas espaçadas sobre título, número de modelo inventado, cartão dentro de cartão, borda lateral colorida, passo a passo em três cartões, título de efeito e barra que não mede nada.
- Título diz o assunto da seção. Texto de tela diz o que a pessoa precisa saber para decidir, uma vez só.
- Só número medido. Sem promessa de velocidade, depoimento ou logotipo inventado.
- Gratuito e de código aberto: sem plano pago. O download aponta para a página de versões do repositório, com o aviso de que não há assinatura. Sem formulário, cookie ou medição de visitas.
- `noindex` até a busca de marca e a abertura ao público.
- Texto de leitura ≥ 15px, toque ≥ 44px, sem rolagem horizontal a 360px, claro e escuro.

## Verificar

1. `node <skill>/scripts/varredura.mjs site`
2. `node site/serve.mjs` e abrir em 360, 390, 1024 e 1440px, claro e escuro.
3. Rodar `scripts/medir-no-navegador.js` da skill no console.

## Publicar

A pasta `site/` é um site estático para a Vercel; `vercel.json` traz os cabeçalhos de segurança. Ao mudar números da Beta (testes, passos, versão), atualizar a seção **Estado da Beta**.

No ar em https://nitido-pc.vercel.app (projeto `nitido-pc`). Para publicar de novo, dentro de `site/`: `npx vercel deploy --prod`.
