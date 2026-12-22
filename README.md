<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/logo-claro.svg">
    <img src=".github/assets/logo.svg" alt="Dojo Hub" width="264">
  </picture>
</p>

<p align="center">Gestão de academias de artes marciais.</p>

---

O Dojo Hub reúne a rotina de uma academia em um só lugar, para um ou vários dojôs: da matrícula com contrato assinado digitalmente até o exame de faixa e o campeonato.

## Recursos

- **Alunos e matrículas.** Ficha online com contrato, assinatura e selfie, ou cadastro direto na secretaria com anexo da ficha em papel. Bolsas parciais ou integrais.
- **Financeiro.** Planos mensais, trimestrais, semestrais ou anuais, boleto e Pix com baixa automática, recebimentos em espécie e caixa.
- **Exames de faixa.** Baterias, rodízio de avaliadores, notas lançadas pelo celular em tempo real e fichas em PDF.
- **Campeonatos.** Inscrições, chaves sorteadas, súmulas e mesa de controle com placar para a TV.
- **Ranking.** Pontuação por competição, por atleta e por dojô, com página pública opcional.
- **Equipe.** Donos, administradores, professores e financeiro, cada um com o acesso que precisa.
- **Conta e suporte.** Nome, foto, senha e exclusão da conta pelo próprio usuário, e mensagens para o suporte direto do sistema.
- **WhatsApp.** Lembretes de mensalidade e avisos automáticos para os responsáveis.

## Tecnologia

| Camada | Ferramentas |
| --- | --- |
| Interface | React, TypeScript, Vite, Tailwind CSS |
| Dados e autenticação | Supabase (PostgreSQL com RLS, Auth, Storage, Realtime) |
| Rotinas no servidor | Supabase Edge Functions (Deno) |
| Pagamentos | Asaas |
| Mensagens | Evolution API |

## Estrutura

```
frontend/                aplicação web
backend/
  supabase/functions/    rotinas no servidor e webhooks
  supabase/templates/    e-mails de autenticação
  servidor-whatsapp/     serviço de mensagens
banco-de-dados/
  migrations/            esquema, regras de acesso e funções, em ordem
  instalar-tudo.sql      todas as migrations em um só arquivo
  scripts/               configuração, consultas e manutenção
  testes/                testes automatizados do banco
```

## Licença

Software proprietário. Todos os direitos reservados. Consulte [LICENSE](LICENSE).

