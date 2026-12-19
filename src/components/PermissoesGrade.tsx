import {
  Check,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
  obterMatrizPermissoes,
  restaurarPermissoesPadrao,
  salvarMatrizPermissoes,
} from '../services/api'
import type {
  CargoConvidavel,
  MapaPermissoes,
  MatrizPermissoes,
  MatrizPermissoesResposta,
  ModuloPermissao,
  NivelPermissao,
} from '../types'
import { mensagemErro } from '../utils/erro'
import { GlaziaSpinner } from './ui/GlaziaSpinner'

const ROTULO_CARGO: Record<CargoConvidavel, string> = {
  ADM: 'ADM',
  VENDAS: 'Vendas',
  SOCIO: 'Sócio',
}

const ROTULO_NIVEL: Record<NivelPermissao, string> = {
  nenhum: 'Sem acesso',
  ver: 'Ver',
  editar: 'Editar',
}

const DICA_MODULO: Record<ModuloPermissao, string> = {
  vendas: 'Lançar e consultar vendas',
  custos: 'Custos de material e de estoque',
  clientes: 'Cadastro de clientes',
  custos_fixos: 'Aluguel, salários e outras despesas fixas',
  caixa: 'Fluxo de caixa, contas a pagar e a receber',
  analise: 'Resultado, rentabilidade, metas e painel',
  equipe: 'Lista da equipe e convites',
  exportar: 'Baixar PDF e Excel',
}

type Grade = Record<CargoConvidavel, MapaPermissoes>

/** Só as células que mudaram em relação ao que está salvo. */
function diferencas(atual: Grade, salvo: Grade): MatrizPermissoes {
  const out: MatrizPermissoes = {}
  for (const cargo of Object.keys(atual) as CargoConvidavel[]) {
    for (const modulo of Object.keys(atual[cargo]) as ModuloPermissao[]) {
      if (atual[cargo][modulo] !== salvo[cargo]?.[modulo]) {
        out[cargo] = { ...out[cargo], [modulo]: atual[cargo][modulo] }
      }
    }
  }
  return out
}

/**
 * Grade cargo × módulo. O Diretor tem tudo e não aparece; o padrão reproduz
 * as regras antigas de cada cargo.
 */
export function PermissoesGrade() {
  const [dados, setDados] = useState<MatrizPermissoesResposta | null>(null)
  const [grade, setGrade] = useState<Grade | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [salvando, setSalvando] = useState(false)
  const [confirmarRestaurar, setConfirmarRestaurar] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)

  useEffect(() => {
    let ativo = true
    obterMatrizPermissoes()
      .then((res) => {
        if (!ativo) return
        setDados(res)
        setGrade(res.matriz)
      })
      .catch((cause) => {
        if (ativo)
          setErro(
            mensagemErro(cause, 'Não foi possível carregar as permissões'),
          )
      })
      .finally(() => {
        if (ativo) setCarregando(false)
      })
    return () => {
      ativo = false
    }
  }, [])

  const mudancas = useMemo(
    () => (grade && dados ? diferencas(grade, dados.matriz) : {}),
    [grade, dados],
  )
  const qtdMudancas = Object.values(mudancas).reduce(
    (n, m) => n + Object.keys(m ?? {}).length,
    0,
  )
  const personalizada = useMemo(
    () =>
      dados
        ? Object.keys(diferencas(dados.matriz, dados.padrao)).length > 0
        : false,
    [dados],
  )

  function aplicar(res: MatrizPermissoesResposta, mensagem: string) {
    setDados(res)
    setGrade(res.matriz)
    setOk(mensagem)
  }

  async function salvar() {
    if (!qtdMudancas) return
    setSalvando(true)
    setErro(null)
    setOk(null)
    try {
      aplicar(
        await salvarMatrizPermissoes(mudancas),
        'Permissões salvas. Valem a partir da próxima ação de cada pessoa.',
      )
    } catch (cause) {
      setErro(mensagemErro(cause, 'Não foi possível salvar as permissões'))
    } finally {
      setSalvando(false)
    }
  }

  async function restaurar() {
    setSalvando(true)
    setErro(null)
    setOk(null)
    try {
      aplicar(
        await restaurarPermissoesPadrao(),
        'Permissões de volta ao padrão.',
      )
      setConfirmarRestaurar(false)
    } catch (cause) {
      setErro(mensagemErro(cause, 'Não foi possível restaurar o padrão'))
    } finally {
      setSalvando(false)
    }
  }

  return (
    <section className="glass fade-up perm-grade" aria-labelledby="perm-titulo">
      <div className="conta-card-head">
        <span className="conta-card-icon">
          <ShieldCheck size={18} />
        </span>
        <div>
          <h3 id="perm-titulo">O que cada cargo acessa</h3>
          <p>
            Você, como Diretor, acessa tudo. Ajuste aqui o que ADM, Vendas e
            Sócio podem ver ou editar.
          </p>
        </div>
      </div>

      {carregando ? (
        <p className="loading-inline">
          <GlaziaSpinner size={18} /> Carregando permissões…
        </p>
      ) : !dados || !grade ? (
        erro && <p className="lanc-error">{erro}</p>
      ) : (
        <>
          <div
            className="perm-tabela"
            role="table"
            aria-label="Permissões por cargo"
          >
            <div className="perm-linha perm-cabecalho" role="row">
              <span role="columnheader">Módulo</span>
              {dados.cargos.map((cargo) => (
                <span key={cargo} role="columnheader">
                  {ROTULO_CARGO[cargo]}
                </span>
              ))}
            </div>
            {dados.modulos.map((modulo) => {
              const travado =
                modulo.id === 'exportar' && !dados.planoPermiteExportar
              return (
                <div className="perm-linha" role="row" key={modulo.id}>
                  <div className="perm-modulo" role="rowheader">
                    <strong>{modulo.nome}</strong>
                    <span>
                      {travado
                        ? 'Não incluído no plano atual'
                        : DICA_MODULO[modulo.id]}
                    </span>
                  </div>
                  {dados.cargos.map((cargo) => {
                    const valor = grade[cargo][modulo.id]
                    const mudou = valor !== dados.matriz[cargo][modulo.id]
                    const foraDoPadrao =
                      valor !== dados.padrao[cargo][modulo.id]
                    return (
                      <label
                        key={cargo}
                        role="cell"
                        className={`perm-celula${mudou ? ' mudou' : ''}${
                          foraDoPadrao ? ' fora-padrao' : ''
                        }`}
                      >
                        <span className="perm-cargo">
                          {ROTULO_CARGO[cargo]}
                        </span>
                        <select
                          value={valor}
                          disabled={travado || salvando}
                          aria-label={`${modulo.nome} para ${ROTULO_CARGO[cargo]}`}
                          onChange={(e) => {
                            const nivel = e.target.value as NivelPermissao
                            setOk(null)
                            setGrade((g) =>
                              g
                                ? {
                                    ...g,
                                    [cargo]: {
                                      ...g[cargo],
                                      [modulo.id]: nivel,
                                    },
                                  }
                                : g,
                            )
                          }}
                        >
                          {modulo.niveis.map((nivel) => (
                            <option key={nivel} value={nivel}>
                              {ROTULO_NIVEL[nivel]}
                            </option>
                          ))}
                        </select>
                      </label>
                    )
                  })}
                </div>
              )
            })}
          </div>

          <p className="perm-legenda">
            <span className="perm-ponto" aria-hidden="true" /> Diferente do
            padrão do cargo. Quem perde o acesso a uma tela deixa de vê-la na
            próxima ação.
          </p>

          {erro && <p className="lanc-error">{erro}</p>}
          {ok && (
            <p className="conta-ok">
              <Check size={16} /> {ok}
            </p>
          )}

          <div className="perm-acoes">
            {confirmarRestaurar ? (
              <div className="perm-confirmar" role="alert">
                <span>Voltar todas as células ao padrão?</span>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={salvando}
                  onClick={() => setConfirmarRestaurar(false)}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="btn btn-accent"
                  disabled={salvando}
                  onClick={() => void restaurar()}
                >
                  Sim, restaurar
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-ghost"
                disabled={salvando || (!personalizada && !qtdMudancas)}
                onClick={() => setConfirmarRestaurar(true)}
              >
                <RotateCcw size={16} /> Restaurar padrão
              </button>
            )}
            <button
              type="button"
              className="btn btn-accent"
              disabled={salvando || !qtdMudancas}
              onClick={() => void salvar()}
            >
              {salvando ? <GlaziaSpinner size={16} /> : null}
              {qtdMudancas
                ? `Salvar ${qtdMudancas} ${qtdMudancas === 1 ? 'alteração' : 'alterações'}`
                : 'Salvar alterações'}
            </button>
          </div>
        </>
      )}
    </section>
  )
}
