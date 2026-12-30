# Adedanha

O jogo do Stop para jogar com a turma pelo celular. Até 30 pessoas por sala, sem conta e sem instalar nada.

## Publicar na internet

Precisa de uma conta no GitHub e outra no Render, as mesmas dos outros jogos. Não precisa de banco de dados.

1. Descompacte `adedanha.zip`.
2. No GitHub, crie um repositório chamado `adedanha`, escolha **uploading an existing file**, arraste tudo o que está dentro da pasta e clique em **Commit changes**.
3. No Render, clique em **New**, depois em **Web Service**, e escolha o repositório `adedanha`. Preencha:
   - Language: `Node`
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Instance Type: `Free`
4. Crie o serviço. O link termina em `.onrender.com`.

No plano gratuito, o jogo dorme depois de 15 minutos parado e leva cerca de um minuto para acordar. Se o servidor reiniciar, as salas abertas são perdidas.

## Como se joga

1. Quem cria a sala escolhe as categorias, o tempo, as rodadas e as letras. Todos podem acrescentar categorias.
2. A letra é sorteada e cada um preenche a sua folha.
3. Quem completar tudo aperta **STOP** e a folha de todo mundo trava.
4. A turma confere uma categoria de cada vez. Se mais da metade dos outros jogadores marcar "Não vale", a resposta zera.
5. Resposta única vale 10 pontos, repetida vale 5 e em branco vale zero. Acento, maiúscula e plural com "s" não contam como diferença.

As categorias que você acrescenta ficam guardadas no seu celular e voltam, desligadas, quando você criar outra sala.

## Mudar o jogo

No começo de `server.js` estão as categorias clássicas, as letras e os pontos.

A fonte Overpass é livre (licença em `fonte-licenca.txt`).
