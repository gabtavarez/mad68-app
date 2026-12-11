# MAD68 Pro

App de Windows para controlar a iluminação do **MadLions MAD68 Pro** sem o driver oficial: mais de 160 efeitos, presets, 4 cores, camada reativa, jogos, efeitos de áudio e plugin para o SignalRGB. Roda em segundo plano na bandeja do relógio.

## Instalar

1. Baixe o `MAD68-Pro-Setup-x.y.z.exe` na [última release](../../releases/latest) e execute.
   (O Windows pode mostrar "Windows protegeu seu PC", porque o instalador não é assinado: clique em *Mais informações > Executar assim mesmo*.)
2. O app abre, inicia junto com o Windows (minimizado) e fica na bandeja. Fechar a janela só a esconde.

Se você usava o serviço antigo (`Abrir-Painel.bat`), não precisa desinstalar: o app assume a porta, remove o atalho de inicialização antigo e mantém seus presets (`%APPDATA%\MAD68\config.json`).

## Bandeja

Botão direito no ícone: abrir painel, liberar/reconectar o teclado (para usar o SignalRGB), instalar o plugin do SignalRGB, iniciar com o Windows, verificar atualizações, abrir a pasta de dados e o log (`app.log`).

## Atualizações

O app verifica a cada 6 horas e baixa novas versões da página de [Releases](../../releases). Quando terminar, pergunta se quer reiniciar.

## Publicar uma versão nova (para o mantenedor)

```bash
# 1. aumente "version" em package.json (ex.: 1.0.1)
git commit -am "v1.0.1"
git push
```

Todo push que altera `package.json` na branch `main` (ou uma tag `v*`) faz o GitHub Actions gerar o instalador e criar a release `v<versão>` sozinho. Também dá para rodar manualmente em Actions > Release > Run workflow.

## Desenvolvimento

```bash
npm install
npm start          # roda o app (Electron)
npm run dist       # gera o instalador em dist/ (Windows)
```

`src/server.js` também roda sozinho (`node src/server.js`), como o serviço antigo. `extras/painel-standalone.html` é a versão de página única (WebHID, Chrome/Edge) sem o serviço.
