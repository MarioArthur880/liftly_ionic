import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  IonContent, IonHeader, IonToolbar, IonTitle,
  IonIcon, IonButton
} from '@ionic/angular/standalone';
import { RouterModule } from '@angular/router';
import { NavController } from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  barbellOutline, flameOutline,
  playCircleOutline, play
} from 'ionicons/icons';

import { AuthService } from '../../services/auth.service';
import { DivisaoService } from '../../services/divisao.service';
import { HistoricoService } from '../../services/historico.service';
import { UsuarioModel } from '../../model/usuario.model';
import { DivisaoModel } from '../../model/divisao.model';

@Component({
  selector: 'app-dashboard',
  templateUrl: './dashboard.page.html',
  styleUrls: ['./dashboard.page.scss'],
  standalone: true,
  imports: [
    IonButton, IonIcon, IonContent, IonHeader, IonToolbar,
    CommonModule, RouterModule
  ]
})
export class DashboardPage implements OnInit {

  usuario: UsuarioModel;
  divisoes: DivisaoModel[] = [];
  totalTreinos = 0;
  totalSessoes = 0;
  sessoesSemana = 0;

  constructor(
    private authService: AuthService,
    private divisaoService: DivisaoService,
    private historicoService: HistoricoService,
    private navController: NavController
  ) {
    addIcons({
      'barbell-outline': barbellOutline,
      'flame-outline': flameOutline,
      'play-circle-outline': playCircleOutline,
      play
    });
    this.usuario = new UsuarioModel();
  }

  ngOnInit() {}

  ionViewWillEnter() {
    this.usuario = this.authService.obterSessao();
    this.divisaoService.listarPorUsuario(this.usuario.id).subscribe(divisoes => {
      this.divisoes = divisoes;
      this.totalTreinos = divisoes.length;
    });
    this.historicoService.listarPorUsuario(this.usuario.id).subscribe(historico => {
      this.totalSessoes = historico.length;
      const limite = Date.now() - 7 * 24 * 60 * 60 * 1000;
      this.sessoesSemana = historico.filter(h => new Date(h.dataInicio).getTime() >= limite).length;
    });
  }

  get saudacao(): string {
    const hora = new Date().getHours();
    return hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite';
  }

  get primeiroNome(): string {
    return (this.usuario.nome || '').trim().split(/\s+/)[0] || 'Atleta';
  }

  gruposMusculares(divisao: DivisaoModel): string {
    const grupos = new Set<string>();
    for (const e of divisao.exercicios) if (e.grupoMuscular) grupos.add(e.grupoMuscular);
    return [...grupos].slice(0, 3).join(', ');
  }

  iniciarTreino(divisao: DivisaoModel) {
    this.navController.navigateForward(`/executar-treino/${divisao.id}`);
  }
}
