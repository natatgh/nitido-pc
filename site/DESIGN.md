---
name: Nítido PC, página do produto
colors:
  fundo: "#ecebf4"
  superficie: "#f8f7fd"
  rebaixo: "#dfddeb"
  tinta: "#17142b"
  tinta-2: "#4d4872"
  linha: "#bcb7d8"
  acao: "#ffd166"
  acao-texto: "#17142b"
  ok: "#0d6b4c"
  alerta: "#8a5a00"
  dark-fundo: "#08070f"
  dark-superficie: "#15132a"
  dark-tinta: "#f3f1ff"
---

# Design da página do produto

Feito com a skill `cara-propria`. Os tokens estão em `styles.css` e seguem os do app (`public/styles.css`).

## Mundo

- **Material:** o console de mão do app, pousado numa mesa. Cabeçalho, friso, canal selecionado e rodapé são a carcaça escura nos dois temas.
- **Luz:** borda de 2–3px e sombra dura embaixo (tecla física). Sem sombra difusa, gradiente ou vidro.
- **Ação:** o amarelo do botão Limpar. Um bloco amarelo cheio na página: **Ver as telas**.
- **Voz:** título desenhado com a fonte de pixel do app (`pixel.js`, cópia de `public/pixel.js`); Segoe UI Variable no texto, porque o produto é para Windows; Cascadia Mono em rótulos e números. Nenhuma fonte é baixada.

## Capítulos

| Capítulo | Função | Forma | Porquê |
|---|---|---|---|
| Abertura | fisgar | texto 5/12 e tela real 7/12 | a prova é a própria tela |
| Friso | provar | uma faixa com três regras, mordendo a abertura | três regras medíveis, não benefícios |
| Como funciona | explicar | escada descendente | é uma sequência |
| Simulação | mostrar | console que funciona na página, com canais; capturas reais por link | experimentar convence mais que olhar |
| O que fica no lugar | desarmar objeção | extrato situação → resultado | o medo é perder arquivo |
| Código aberto | desarmar objeção | quadro pergunta → resposta | preço, licença e onde conferir |
| Estado da Beta | ser honesto | duas colunas iguais | conferido e pendente pesam o mesmo |
| Dúvidas e rodapé | desarmar e fechar | perguntas e carcaça | rima com o cabeçalho |

## Regras

- Capturas sempre da tela real, com arquivos fictícios. Nunca com dados de alguém.
- A simulação (`sim/`) repete o comportamento e os textos do app: confirma antes de mover, separa movido de recuperado, deixa o arquivo em uso e uma cópia. Se o app mudar, ela muda junto.
- Movimento: varredura e mapa uma vez ao aparecer, passos e extrato uma vez; nada em laço fora do mascote enquanto procura. Com movimento reduzido, tudo aparece pronto.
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
