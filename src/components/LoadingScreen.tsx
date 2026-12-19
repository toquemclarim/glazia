import { AnimatePresence, motion } from 'framer-motion'
import { useApp } from '../context/AppContext'
import { temSessaoGuardada } from '../lib/supabase'
import { GlaziaMark } from './brand/GlaziaMark'

export function LoadingScreen() {
  const { loading, bootstrapping } = useApp()
  /* Sem sessão: não cobre a landing com “Carregando” fantasma */
  const show = loading || (bootstrapping && temSessaoGuardada())

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          className="loading-screen"
          role="status"
          aria-live="polite"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          {/* Montagem do G: painéis sobem, a letra é escrita, a barra fecha. */}
          <GlaziaMark size={64} motion="assemble" loop />
          <p className="loading-text">Carregando</p>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
