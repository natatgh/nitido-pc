# Segurança

## Avisar uma falha

Não abra uma issue pública. Use o relato privado do GitHub, na aba **Security** do repositório, em **Report a vulnerability**.

Diga a versão do Nítido PC e do Windows, os passos para reproduzir e o que pode acontecer. Não envie senhas, o `historico.json` nem arquivos pessoais.

Este é um projeto aberto em Beta, mantido sem prazo garantido de resposta. Só a versão mais recente recebe correção.

## O que consideramos falha

- Perder, apagar em definitivo ou sobrescrever um arquivo sem a pessoa pedir.
- Agir fora das áreas permitidas, inclusive por links ou caminhos montados.
- Outro site, programa ou usuário conseguir comandar o painel local.
- Obter administrador sem a confirmação do Windows.

## Downloads

Os arquivos ainda não têm assinatura digital. Baixe só da página de versões do repositório e confira o SHA-256 publicado junto: `certutil -hashfile <arquivo> SHA256`.
