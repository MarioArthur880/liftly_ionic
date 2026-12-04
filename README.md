# Liftly

Ionic 8 · Angular 20 · Capacitor 8.

## Rodar

```
npm ci
npm start -- --host 0.0.0.0 --port 8100
npm run build
```

Endereços da API em `src/environments/` (`apiUrl` e `wsUrl`). No celular pela rede, troque `localhost` pelo IP do computador.

## App instalado (Android/iOS)

```
npm run build
npx cap add android      # uma vez
npx cap sync
```

## Chat

`ChatService` usa WebSocket (reconecta sozinho; se cair, o envio segue por HTTP com a mesma chave, sem duplicar).

## Lembrete de treino

`NotificacaoService` agenda uma única notificação local para 24 h depois da última vez que o app foi aberto ou fechado.
Reagenda a cada abertura e cancela ao sair da conta. Só funciona no app instalado, não no navegador.
