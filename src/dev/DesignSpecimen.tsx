import { Download, Plus, Search } from 'lucide-react'
import { useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { GlaziaMark } from '../components/brand/GlaziaMark'
import { EmptyState } from '../components/ui/EmptyState'
import { GlaziaSpinner } from '../components/ui/GlaziaSpinner'
import { KpiCard } from '../components/ui/KpiCard'
import { PageHeader } from '../components/ui/PageHeader'
import { Skeleton } from '../components/ui/Skeleton'
import { StatusBadge } from '../components/ui/StatusBadge'
import { useToast } from '../components/ui/toast-context'
import { ChartTooltip } from '../components/ui/ChartTooltip'
import { DeltaBadge } from '../components/ui/DeltaBadge'
import { BAR_MAX, BAR_RADIUS_V, eixo, formatEixoBRL, useChartTheme } from '../lib/chartTheme'
import './design-specimen.css'

const brl = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const linhas = [
  { venc: '05/12/2026', desc: 'Vidraçaria Horizonte', sub: 'Venda em 28/11 · Sinal', valor: 4820.5, tone: 'pos' as const, status: 'Recebido' },
  { venc: '12/12/2026', desc: 'Construtora Alto Padrão', sub: 'Venda em 02/12', valor: 12890, tone: 'warn' as const, status: 'Em aberto' },
  { venc: '01/12/2026', desc: 'Marcos Oliveira', sub: 'Venda em 20/11 · Saldo a receber', valor: 1350.75, tone: 'neg' as const, status: 'Vencido' },
  { venc: '18/12/2026', desc: 'Esquadrias Lima', sub: 'Venda em 10/12', valor: 7600, tone: 'info' as const, status: 'Previsto' },
]

const produtos = [
  { produto: 'Box', lucro: 8420 },
  { produto: 'Janela', lucro: 5310 },
  { produto: 'Porta', lucro: 2190 },
  { produto: 'Espelho', lucro: -640 },
  { produto: 'Guarda-corpo', lucro: 3920 },
]

/** Mostruário do design system — só em desenvolvimento (/__ds). */
export function DesignSpecimen() {
  const toast = useToast()
  const [tipo, setTipo] = useState<'in' | 'out'>('in')
  const [replay, setReplay] = useState(0)
  const chart = useChartTheme()
  const confronto = [
    { nome: 'Faturamento', valor: 96210, fill: chart.receita },
    { nome: 'Custos variáveis', valor: 41980, fill: chart.custo },
    { nome: 'Custos fixos', valor: 35780, fill: chart.custo },
  ]

  return (
    <div className="ds">
      <PageHeader
        eyebrow="Dezembro de 2026"
        title="Design system"
        description="Componentes, estados e a linguagem de movimento do G — referência viva para as telas."
        actions={
          <>
            <button className="btn btn-ghost">
              <Download size={15} /> Exportar
            </button>
            <button className="btn btn-primary" onClick={() => toast.success('Venda salva', 'Ped. 000123 · R$ 4.820,50')}>
              <Plus size={15} /> Nova venda
            </button>
          </>
        }
      />

      <div className="kpi-row">
        <KpiCard label="Resultado do mês" value={brl(18452.3)} tone="pos" tonedValue delta={12.4} />
        <KpiCard label="Receita" value={brl(96210)} tone="accent" delta={-3.2} />
        <KpiCard label="Custos variáveis" value={brl(41980.12)} delta={5.1} invertDelta />
        <KpiCard label="Caixa disponível" value={brl(23104.9)} meta="Atualizado hoje, 14:32" />
      </div>

      <section className="analise-dupla">
        <div className="glass analise-bloco profit">
          <header>
            <div className="analise-bloco-titulo">
              <p className="section-title">Análise do mês · DRE</p>
              <StatusBadge tone="pos">Mês rentável</StatusBadge>
            </div>
            <p>Baseado no que foi <strong>vendido</strong> em Dezembro de 2026 (data da venda).</p>
          </header>
          <div className="analise-bloco-destaque">
            <span className="analise-bloco-rotulo">Resultado operacional</span>
            <div className="analise-bloco-valor">+{brl(18452.3)}</div>
            <DeltaBadge value={12.4} label="vs. mês anterior" />
          </div>
          <div className="analise-bloco-grid">
            <div><span>Faturamento</span><strong>{brl(96210)}</strong><DeltaBadge value={-3.2} /></div>
            <div><span>Custos variáveis</span><strong>{brl(41980.12)}</strong><small className="analise-cv-split">Vendas {brl(38100)} · Estoque {brl(3880.12)}</small><DeltaBadge invert value={5.1} /></div>
            <div><span>Custos fixos</span><strong>{brl(35777.58)}</strong><DeltaBadge invert value={0} /></div>
            <div><span>Meta confortável</span><strong>{brl(82000)}</strong></div>
          </div>
        </div>
        <div className="glass analise-bloco deficit">
          <header>
            <div className="analise-bloco-titulo">
              <p className="section-title">Fluxo de caixa</p>
              <StatusBadge tone="neg">Caixa apertado</StatusBadge>
            </div>
            <p>Dinheiro que <strong>entra e sai</strong> no mês.</p>
          </header>
          <div className="analise-bloco-destaque">
            <span className="analise-bloco-rotulo">Saldo do mês</span>
            <div className="analise-bloco-valor">{brl(-4210.4)}</div>
          </div>
          <div className="analise-bloco-grid">
            <div><span>Entradas previstas</span><strong>{brl(52300)}</strong></div>
            <div><span>Entradas recebidas</span><strong className="ok">{brl(31590.6)}</strong></div>
            <div><span>Saídas pagas</span><strong>{brl(35801)}</strong></div>
            <div><span>Saldo previsto</span><strong className="warn">{brl(-1240)}</strong></div>
          </div>
        </div>
      </section>

      <div className="charts-grid">
        <div className="glass chart-panel">
          <h3>Confronto do mês</h3>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={confronto} maxBarSize={BAR_MAX * 2}>
              <CartesianGrid stroke={chart.grid} vertical={false} />
              <XAxis dataKey="nome" {...eixo(chart, 12)} />
              <YAxis {...eixo(chart)} width={72} tickFormatter={formatEixoBRL} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: chart.grid }} />
              <Bar dataKey="valor" name="Valor" radius={BAR_RADIUS_V}>
                {confronto.map((e) => <Cell key={e.nome} fill={e.fill} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="glass chart-panel">
          <h3>Lucro por produto</h3>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={produtos} maxBarSize={BAR_MAX}>
              <CartesianGrid stroke={chart.grid} vertical={false} />
              <XAxis dataKey="produto" {...eixo(chart, 12)} />
              <YAxis {...eixo(chart)} width={72} tickFormatter={formatEixoBRL} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: chart.grid }} />
              <ReferenceLine y={0} stroke={chart.axis} />
              <Bar dataKey="lucro" name="Lucro" radius={BAR_RADIUS_V}>
                {produtos.map((p) => <Cell key={p.produto} fill={p.lucro < 0 ? chart.negativo : chart.receita} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="toolbar boxed">
        <div className="toolbar-group">
          <div className="field-affix" style={{ width: 260 }}>
            <Search size={15} className="affix" />
            <input className="input" placeholder="Buscar cliente ou pedido" />
          </div>
          <div className="month-select">
            <select defaultValue="2026-12">
              <option value="2026-12">Dezembro de 2026</option>
              <option value="2026-11">Novembro de 2026</option>
            </select>
          </div>
        </div>
        <div className="toolbar-group">
          <div className="segmented">
            <button className="active">Todos</button>
            <button>Em aberto</button>
            <button>Recebidos</button>
          </div>
        </div>
      </div>

      <section className="glass ds-block">
        <div className="panel-head">
          <div>
            <h3>Contas a receber</h3>
            <p>Entradas previstas no mês, por vencimento.</p>
          </div>
          <StatusBadge tone="accent">4 lançamentos</StatusBadge>
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th className="date">Vencimento</th>
                <th>Cliente / descrição</th>
                <th>Status</th>
                <th className="num">Valor</th>
                <th className="actions">Ação</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l, i) => (
                <tr key={l.desc} aria-selected={i === 1 ? true : undefined}>
                  <td className="date">{l.venc}</td>
                  <td className="strong">
                    {l.desc}
                    <span className="cell-sub">{l.sub}</span>
                  </td>
                  <td>
                    <StatusBadge tone={l.tone}>{l.status}</StatusBadge>
                  </td>
                  <td className="num">{brl(l.valor)}</td>
                  <td className="actions">
                    <button className="btn btn-ghost btn-sm">Recebido</button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3}>Total do mês</td>
                <td className="num">{brl(26661.25)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <div className="ds-grid">
        <section className="glass ds-block panel-body">
          <p className="section-title">Formulário</p>
          <div className="form-grid">
            <div className="field">
              <label>Cliente</label>
              <input placeholder="Nome ou matrícula" />
            </div>
            <div className="field">
              <label>Valor</label>
              <div className="field-affix">
                <span className="affix">R$</span>
                <input inputMode="decimal" defaultValue="4.820,50" />
              </div>
            </div>
            <div className="field">
              <label>Forma de pagamento</label>
              <select defaultValue="pix">
                <option value="pix">Pix</option>
                <option value="boleto">Boleto</option>
              </select>
            </div>
            <div className="field invalid">
              <label>Vencimento</label>
              <input type="date" defaultValue="2026-12-12" aria-invalid="true" />
              <span className="field-error">Vencimento anterior à data da venda.</span>
            </div>
            <div className="field full">
              <label>Tipo</label>
              <div className="tipo-toggle">
                <button className={`tipo-btn${tipo === 'in' ? ' active-in' : ''}`} onClick={() => setTipo('in')}>Entrada</button>
                <button className={`tipo-btn${tipo === 'out' ? ' active-out' : ''}`} onClick={() => setTipo('out')}>Saída</button>
              </div>
            </div>
            <div className="field full">
              <label>Observação</label>
              <textarea placeholder="Opcional" />
              <span className="field-hint">Aparece no relatório de vendas.</span>
            </div>
          </div>
          <div className="form-actions">
            <button className="btn btn-ghost">Cancelar</button>
            <button className="btn btn-primary" aria-busy="true">
              <GlaziaSpinner size={16} /> Salvando…
            </button>
          </div>
        </section>

        <section className="glass ds-block panel-body">
          <p className="section-title">Botões e estados</p>
          <div className="btn-group">
            <button className="btn btn-primary">Primária</button>
            <button className="btn btn-secondary">Secundária</button>
            <button className="btn btn-ghost">Ghost</button>
            <button className="btn btn-danger">Excluir</button>
            <button className="btn btn-link">Link</button>
          </div>
          <div className="btn-group" style={{ marginTop: 12 }}>
            <button className="btn btn-primary btn-sm">Pequeno</button>
            <button className="btn btn-ghost btn-sm">Pequeno</button>
            <button className="btn btn-primary" disabled>Desabilitado</button>
            <button className="btn-icon" aria-label="Buscar"><Search size={16} /></button>
          </div>

          <p className="section-title" style={{ marginTop: 24 }}>Status</p>
          <div className="btn-group">
            <StatusBadge tone="pos">Recebido</StatusBadge>
            <StatusBadge tone="warn">Em aberto</StatusBadge>
            <StatusBadge tone="neg">Vencido</StatusBadge>
            <StatusBadge tone="info">Previsto</StatusBadge>
            <StatusBadge>Cancelado</StatusBadge>
            <span className="tag">Novo</span>
          </div>

          <p className="section-title" style={{ marginTop: 24 }}>Avisos</p>
          <div className="notice" data-tone="warn">
            Há 2 despesas fixas vencidas sem pagamento registrado.
          </div>

          <p className="section-title" style={{ marginTop: 24 }}>Carregando</p>
          <div style={{ display: 'grid', gap: 8 }}>
            <Skeleton variant="value" />
            <Skeleton count={3} />
          </div>
        </section>
      </div>

      <section className="glass ds-block panel-body">
        <div className="panel-header">
          <p className="section-title" style={{ margin: 0 }}>Linguagem de movimento do G</p>
          <button className="btn btn-ghost btn-sm" onClick={() => setReplay((n) => n + 1)}>Repetir</button>
        </div>
        <div className="ds-compare">
          <figure><img src="/logo-g-mark.png" alt="" height={180} /><figcaption>PNG oficial</figcaption></figure>
          <figure><GlaziaMark size={180} /><figcaption>Vetor (GlaziaMark)</figcaption></figure>
        </div>
        <div className="ds-motion" key={replay}>
          <figure><GlaziaMark size={72} /><figcaption>Estático</figcaption></figure>
          <figure><GlaziaMark size={72} motion="assemble" loop /><figcaption>Montagem → processamento</figcaption></figure>
          <figure><GlaziaMark size={72} motion="process" /><figcaption>Processamento</figcaption></figure>
          <figure><GlaziaMark size={72} motion="confirm" /><figcaption>Confirmação</figcaption></figure>
          <figure><GlaziaMark size={72} motion="idle" /><figcaption>Repouso (vazio)</figcaption></figure>
          <figure className="ds-spinners">
            <span><GlaziaSpinner size={14} /><GlaziaSpinner size={16} /><GlaziaSpinner size={24} /><GlaziaSpinner size={48} /></span>
            <figcaption>Spinner 14 · 16 · 24 · 48</figcaption>
          </figure>
        </div>
      </section>

      <section className="glass ds-block">
        <EmptyState
          title="Nenhuma venda neste mês"
          description="Lance a primeira venda para ver DRE, caixa e rentabilidade."
          action={<button className="btn btn-primary btn-sm"><Plus size={14} /> Lançar venda</button>}
        />
      </section>

      <div className="ds-dialog-demo">
        <div className="dialog sm" role="dialog" aria-label="Exemplo">
          <div className="dialog-head">
            <div>
              <h3>Confirmar recebimento</h3>
              <p>Construtora Alto Padrão · vence 12/12</p>
            </div>
          </div>
          <div className="dialog-body">
            <div className="field">
              <label>Data do recebimento</label>
              <input type="date" defaultValue="2026-12-12" />
            </div>
          </div>
          <div className="dialog-foot">
            <button className="btn btn-ghost">Cancelar</button>
            <button className="btn btn-primary">Confirmar</button>
          </div>
        </div>
      </div>
    </div>
  )
}
