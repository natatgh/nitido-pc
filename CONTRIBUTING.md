# Como contribuir

Obrigado por querer ajudar. O Nítido PC mexe em arquivos de outras pessoas, então a segurança vem antes de qualquer função nova.

## Preparar

Windows 10 ou 11 de 64 bits e Node.js 22 ou superior. Não há dependências para instalar.

```powershell
npm.cmd run verify
node src/start.js
```

Os testes criam os próprios arquivos; alguns passam pela Lixeira real e os restauram, e alguns usam chaves de registro de teste. Para abrir o painel sem risco de pedir administrador, esvaziar a Lixeira, atualizar ou desinstalar, defina `NITIDO_ENSAIO=1`. Para o instalador, veja [Montar o pacote](README.md#montar-o-pacote).

## Regras do projeto

- Nada é movido sem a pessoa confirmar, e cada item é conferido de novo na hora.
- Limpeza vai para a Lixeira, com restauração. Se não der para garantir, o arquivo fica.
- Teste com arquivos criados pelo próprio teste, em pasta isolada. Nunca com dados reais.
- Sem dependências npm, sem telemetria e sem carregar nada da internet na interface.
- As proteções da API local (endereço, origem e chave) não podem ser afrouxadas.
- Só número medido. Sem promessa de desempenho.

## O que não entra

- Ativadores, contorno de licença ou de anticheat.
- Desligar antivírus, SmartScreen, UAC ou outras proteções do Windows.
- Apagar em definitivo logs de eventos, cookies, histórico ou documentos recentes.
- Programas ou trechos de terceiros sem permissão de redistribuição comprovada.

## Enviar uma mudança

1. Abra uma issue antes, se a mudança for grande ou criar uma ação que altera o sistema.
2. Escreva o teste junto. `npm.cmd run verify` precisa passar.
3. Commits no formato `feat:`, `fix:`, `docs:`, `test:`, `refactor:` ou `chore:`.
4. Diga no pull request o que você testou de verdade e o que não testou.

Ao contribuir, você concorda em distribuir a sua mudança sob a [licença MIT](LICENSE) do projeto.
