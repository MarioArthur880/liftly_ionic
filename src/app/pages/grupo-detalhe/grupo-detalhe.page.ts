import { Component, ViewChild, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  IonContent, IonHeader, IonTitle, IonToolbar, IonButtons, IonButton,
  IonIcon, IonBackButton, IonTextarea, IonModal, IonFooter, IonSegment, IonSegmentButton, IonLabel
} from '@ionic/angular/standalone';
import { AlertController, ToastController } from '@ionic/angular';
import { Subscription } from 'rxjs';
import { addIcons } from 'ionicons';
import {
  personAddOutline, keyOutline, flameOutline, trophyOutline, chatbubbleEllipsesOutline,
  sendOutline, imageOutline, closeOutline, copyOutline, chatbubblesOutline
} from 'ionicons/icons';

import { GrupoDetalheModel } from '../../model/grupo.model';
import { MensagemModel } from '../../model/mensagem.model';
import { AuthService } from '../../services/auth.service';
import { GrupoService } from '../../services/grupo.service';
import { novaChaveEnvio } from '../../services/envio-key';
import { ChatService, ChatEstado } from '../../services/chat.service';

type Aba = 'ranking' | 'chat';

@Component({
  selector: 'app-grupo-detalhe',
  templateUrl: './grupo-detalhe.page.html',
  styleUrls: ['./grupo-detalhe.page.scss'],
  standalone: true,
  imports: [
    IonModal, IonTextarea, IonIcon, IonButton, IonButtons, IonFooter, IonSegment, IonSegmentButton, IonLabel,
    IonBackButton, IonTitle, IonContent, IonHeader, IonToolbar,
    CommonModule, FormsModule
  ]
})
export class GrupoDetalhePage implements OnDestroy {

  grupo: GrupoDetalheModel = new GrupoDetalheModel();
  usuarioId = '';
  grupoId = '';
  carregando = true;
  aba: Aba = 'ranking';
  mensagens: MensagemModel[] = [];
  novaMensagem = '';
  foto: string | null = null;
  preparandoFoto = false;
  fotoAberta: string | null = null;
  carregandoMensagens = true;
  atualizandoMensagens = false;
  enviandoMensagem = false;
  erroChat = false;
  naoLidas = 0;
  estadoChat: ChatEstado = 'desconectado';
  @ViewChild(IonContent) conteudo?: IonContent;
  private envioPendente: { texto: string; imagem: string | null; chave: string } | null = null;
  private inscricoes = new Subscription();

  constructor(
    private route: ActivatedRoute,
    private grupoService: GrupoService,
    private chatService: ChatService,
    private authService: AuthService,
    private alertController: AlertController,
    private toastController: ToastController
  ) {
    addIcons({
      'person-add-outline': personAddOutline, 'key-outline': keyOutline,
      'flame-outline': flameOutline, 'trophy-outline': trophyOutline,
      'chatbubble-ellipses-outline': chatbubbleEllipsesOutline,
      'send-outline': sendOutline, 'image-outline': imageOutline, 'close-outline': closeOutline,
      'copy-outline': copyOutline, 'chatbubbles-outline': chatbubblesOutline
    });
  }

  ionViewWillEnter() {
    this.usuarioId = this.authService.obterSessao().id;
    this.grupoId = this.route.snapshot.paramMap.get('id') || '';
    this.carregar();
    this.abrirChatAoVivo();
  }

  ionViewWillLeave() {
    this.fecharChatAoVivo();
  }

  ngOnDestroy() {
    this.fecharChatAoVivo();
  }

  carregar() {
    if (!this.grupoId) return;
    this.carregando = true;
    this.grupoService.buscarDetalhe(this.grupoId).subscribe({
      next: (grupo) => {
        this.grupo = grupo;
        this.carregando = false;
        this.carregarMensagens(true);
      },
      error: () => {
        this.carregando = false;

      }
    });
  }

  private abrirChatAoVivo() {
    this.fecharChatAoVivo();
    this.inscricoes = new Subscription();
    this.inscricoes.add(this.chatService.estado$.subscribe(estado => this.estadoChat = estado));
    this.inscricoes.add(this.chatService.mensagens$.subscribe(mensagem => this.aoReceberMensagem(mensagem)));

    this.inscricoes.add(this.chatService.reconectado$.subscribe(() => this.carregarMensagens(false)));
    this.chatService.entrar(this.grupoId);
  }

  private fecharChatAoVivo() {
    this.fotoAberta = null;
    this.inscricoes.unsubscribe();
    this.chatService.sair();
  }

  private async aoReceberMensagem(mensagem: MensagemModel) {
    if (mensagem.grupoId !== this.grupoId) return;
    const proprio = this.minhaMensagem(mensagem);
    const pertoDoFim = await this.pertoDoFim();
    this.mesclarMensagens([mensagem]);
    if (this.aba === 'chat') {
      if (pertoDoFim || proprio) this.rolarChat();
    } else if (!proprio) {
      this.naoLidas++;
    }
  }

  carregarMensagens(exibirLoading = false) {
    if (!this.grupoId || this.atualizandoMensagens) return;
    this.atualizandoMensagens = true;
    if (exibirLoading) this.carregandoMensagens = true;
    this.chatService.listar(this.grupoId).subscribe({
      next: async mensagens => {
        const pertoDoFim = await this.pertoDoFim();
        this.mesclarMensagens(mensagens);
        if (this.aba === 'chat' && (pertoDoFim || exibirLoading)) this.rolarChat();
        this.erroChat = false;
        this.carregandoMensagens = false;
        this.atualizandoMensagens = false;
      },
      error: () => {
        this.erroChat = true;
        this.carregandoMensagens = false;
        this.atualizandoMensagens = false;
      }
    });
  }

  enviarMensagem() {
    const texto = this.novaMensagem.trim();
    if ((!texto && !this.foto) || this.enviandoMensagem || this.preparandoFoto) return;
    if (texto.length > 1000) {
      this.exibirMensagem('A mensagem deve ter no máximo 1000 caracteres.');
      return;
    }

    this.enviandoMensagem = true;
    if (!this.envioPendente || this.envioPendente.texto !== texto || this.envioPendente.imagem !== this.foto) {
      this.envioPendente = { texto, imagem: this.foto, chave: novaChaveEnvio() };
    }
    this.chatService.enviar(this.grupoId, texto, this.foto, this.envioPendente.chave).subscribe({
      next: mensagem => {
        this.mesclarMensagens([mensagem]);
        this.foto = null;
        this.envioPendente = null;
        this.novaMensagem = '';
        this.enviandoMensagem = false;
        this.erroChat = false;
        this.rolarChat();
      },
      error: () => {

        this.enviandoMensagem = false;
      }
    });
  }

  teclaNoCampo(evento: KeyboardEvent) {

    if (evento.key === 'Enter' && !evento.shiftKey && !evento.isComposing && window.matchMedia('(hover: hover)').matches) {
      evento.preventDefault();
      this.enviarMensagem();
    }
  }

  private mesclarMensagens(novas: MensagemModel[]) {
    const unicas = new Map([...this.mensagens, ...novas].map(m => [m.id, m]));
    this.mensagens = [...unicas.values()].sort((a, b) =>
      new Date(a.dataEnvio).getTime() - new Date(b.dataEnvio).getTime() || a.id.localeCompare(b.id)
    ).slice(-100);
  }

  private async pertoDoFim(): Promise<boolean> {
    if (!this.conteudo || this.aba !== 'chat') return true;
    const el = await this.conteudo.getScrollElement();
    return el.scrollHeight - el.scrollTop - el.clientHeight < 140;
  }

  private rolarChat() {
    requestAnimationFrame(() => setTimeout(() => this.conteudo?.scrollToBottom(220), 0));
  }

  trocarAba(evento: CustomEvent) {
    const valor = evento.detail.value as Aba;
    if (valor !== 'ranking' && valor !== 'chat') return;
    this.aba = valor;
    if (valor === 'chat') {
      this.naoLidas = 0;
      this.rolarChat();
    }
  }

  mostrarAutor(indice: number): boolean {
    const atual = this.mensagens[indice];
    if (this.minhaMensagem(atual)) return false;
    const anterior = this.mensagens[indice - 1];
    return !anterior || anterior.autorId !== atual.autorId || this.novoDia(indice);
  }

  novoDia(indice: number): boolean {
    const anterior = this.mensagens[indice - 1];
    if (!anterior) return true;
    return new Date(anterior.dataEnvio).toDateString() !== new Date(this.mensagens[indice].dataEnvio).toDateString();
  }

  rotuloDia(data: string): string {
    const valor = new Date(data);
    const hoje = new Date();
    const ontem = new Date();
    ontem.setDate(hoje.getDate() - 1);
    if (valor.toDateString() === hoje.toDateString()) return 'Hoje';
    if (valor.toDateString() === ontem.toDateString()) return 'Ontem';
    return valor.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long' });
  }

  inicial(nome: string): string {
    return (nome || '?').trim().charAt(0).toUpperCase();
  }

  minhaMensagem(mensagem: MensagemModel): boolean {
    return mensagem.autorId === this.usuarioId;
  }

  formatarHora(data: string): string {
    return new Date(data).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  async copiarCodigo() {
    try {
      await navigator.clipboard.writeText(this.grupo.codigoConvite);
      this.exibirMensagem('Código copiado!');
    } catch {
      this.exibirMensagem(`Código: ${this.grupo.codigoConvite}`);
    }
  }

  async selecionarFoto(event: Event) {
    const input = event.target as HTMLInputElement;
    const arquivo = input.files?.[0];
    input.value = '';
    if (!arquivo || this.enviandoMensagem) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(arquivo.type) || arquivo.size > 10 * 1024 * 1024) {
      this.exibirMensagem('Escolha uma foto JPEG, PNG ou WebP de até 10 MB.');
      return;
    }
    this.preparandoFoto = true;
    const url = URL.createObjectURL(arquivo);
    try {
      const imagem = new Image();
      imagem.src = url;
      await imagem.decode();
      const proporcao = Math.min(1, 1280 / Math.max(imagem.width, imagem.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(imagem.width * proporcao));
      canvas.height = Math.max(1, Math.round(imagem.height * proporcao));
      const contexto = canvas.getContext('2d');
      if (!contexto) throw new Error('Canvas indisponível');
      contexto.fillStyle = '#fff';
      contexto.fillRect(0, 0, canvas.width, canvas.height);
      contexto.drawImage(imagem, 0, 0, canvas.width, canvas.height);
      let foto = canvas.toDataURL('image/jpeg', 0.8);
      if (foto.length > 666690) foto = canvas.toDataURL('image/jpeg', 0.55);
      if (foto.length > 666690) throw new Error('Foto muito grande');
      this.foto = foto;
    } catch {
      this.exibirMensagem('Não foi possível preparar essa foto. Escolha uma imagem menor.');
    } finally {
      URL.revokeObjectURL(url);
      this.preparandoFoto = false;
    }
  }

  async convidarPorEmail() {
    const alert = await this.alertController.create({
      header: 'Convidar amigo',
      message: 'Digite o e-mail cadastrado no Liftly do seu amigo.',
      inputs: [{ name: 'email', type: 'email', placeholder: 'email@exemplo.com' }],
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        {
          text: 'Convidar',
          handler: (dados) => {
            const email = (dados.email || '').trim();
            if (!email) {
              this.exibirMensagem('Informe um e-mail válido.');
              return false;
            }
            this.grupoService.convidar(this.grupo.id, email, this.usuarioId).subscribe({
              next: () => this.exibirMensagem('Convite enviado!'),
              error: () => {

              }
            });
            return true;
          }
        }
      ]
    });
    await alert.present();
  }

  async exibirMensagem(texto: string) {
    const toast = await this.toastController.create({ message: texto, duration: 2000, position: 'bottom' });
    await toast.present();
  }
}
