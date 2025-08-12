// app-react/src/App.jsx
import React, { useState, useRef } from 'react';
import { functions } from './firebaseConfig';
import { httpsCallable } from 'firebase/functions';
import Ruleta from './components/Ruleta'; // Asegúrate de que la ruta sea correcta
import './App.css'; 

const logoEmpresaUrl = '/logo.png';

function App() {
  const [currentStep, setCurrentStep] = useState('inicio');
  const [numeroPedido, setNumeroPedido] = useState('');
  const [nombreCliente, setNombreCliente] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [cargando, setCargando] = useState(false);
  const [premioGanado, setPremioGanado] = useState(null);
  const [cargandoRuleta, setCargandoRuleta] = useState(false);
  // --- CAMBIO 1: Añadimos un estado para controlar el sonido del video ---
  const [videoEstaSilenciado, setVideoEstaSilenciado] = useState(true);

  const [configPremiosRuleta, setConfigPremiosRuleta] = useState([
    { id: 'descuento_10_porciento', textoMostradoEnRuleta: '10% DTO', nombre_premio: '10% de Descuento', color: '#FFC0CB' },
    { id: '12000_descuento', textoMostradoEnRuleta: '$12.000', nombre_premio: '12.000 COP de Descuento', color: '#ADD8E6' },
    { id: 'descuento_5_porciento', textoMostradoEnRuleta: '8% DTO', nombre_premio: '8% de Descuento', color: '#90EE90' },
    { id: '10000_descuento', textoMostradoEnRuleta: '$15.000', nombre_premio: '15.000 COP de Descuento', color: '#FFD700' },
    { id: 'descuento_3_porciento', textoMostradoEnRuleta: '5% DTO', nombre_premio: '5% de Descuento', color: '#E6E6FA' },
  ]);

  const ruletaComponentRef = useRef(null);

  const handleEmpezar = () => { setCurrentStep('formulario'); setMensaje(''); };
  
  const handleSubmitValidacion = async (e) => { 
    e.preventDefault();
    if (!numeroPedido.trim() || !nombreCliente.trim()) {
      setMensaje('Por favor, ingresa el número de pedido y tu nombre.');
      return;
    }
    setMensaje('');
    setCargando(true);
    const datosParaEnviarValidacion = { numeroPedido, nombreCliente };
    try {
      const validarParticipanteFunction = httpsCallable(functions, 'validarParticipante');
      const result = await validarParticipanteFunction(datosParaEnviarValidacion);
      const data = result.data;
      if (data.success) {
        setMensaje(''); 
        setCurrentStep('ruleta'); 
      } else {
        setMensaje(`Error: ${data.error}`);
      }
    } catch (error) {
      setMensaje(`Error del servidor (validación - ${error.code || 'desconocido'}): ${error.message || 'Ocurrió un problema.'}`);
    } finally {
      setCargando(false);
    }
  };

  const handleGirarRuletaClick = async () => {
    setMensaje('');
    setCargandoRuleta(true);
    try {
      const girarRuletaFunction = httpsCallable(functions, 'girarRuleta');
      const result = await girarRuletaFunction({ numeroPedido });
      const data = result.data;

      if (data.success && data.premio) {
        if (ruletaComponentRef.current && typeof ruletaComponentRef.current.hacerGirarYDetenerEn === 'function') {
            ruletaComponentRef.current.hacerGirarYDetenerEn(data.premio);
        } else {
            console.warn("Método hacerGirarYDetenerEn no disponible, mostrando premio directamente.");
            setPremioGanado(data.premio);
            setCurrentStep('premio');
        }
      } else {
        setCargandoRuleta(false);
        const mensajeError = data.premio ? 
            `${data.error} (Premio obtenido anteriormente: ${data.premio})` :
            data.error;
        setMensaje(`Error: ${mensajeError}`);
        setCurrentStep('formulario'); 
      }
    } catch (error) {
      setCargandoRuleta(false);
      setMensaje(`Error del servidor (ruleta - ${error.code || 'desconocido'}): ${error.message || 'Ocurrió un problema.'}`);
    }
  };

  const handleGiroVisualCompleto = (premioDeLaRuleta) => {
    setPremioGanado(premioDeLaRuleta);
    setCurrentStep('premio');
    setCargandoRuleta(false);
  };

  const resetearFlujo = () => { 
    setNumeroPedido('');
    setNombreCliente('');
    setMensaje('');
    setPremioGanado(null);
    setCurrentStep('inicio');
    setVideoEstaSilenciado(true); // Reseteamos el estado del video para el próximo usuario
  };

  return (
    <div className="AppContainer">
      {currentStep === 'inicio' && (
        <section className="inicio-section">
          <h1>¡Bienvenido/a!</h1>
          <p>Valida tu pedido para descubrir una sorpresa que hemos preparado para ti.</p>
          <button onClick={handleEmpezar}>Comenzar</button>
        </section>
      )}

      {currentStep === 'formulario' && (
         <section className="formulario-section">
          <h2>Valida tu Compra</h2>
          <form onSubmit={handleSubmitValidacion} className="validation-form">
            <div>
              <label htmlFor="numeroPedidoInput">Número de Pedido:</label>
              <input type="text" id="numeroPedidoInput" value={numeroPedido} onChange={(e) => setNumeroPedido(e.target.value)} />
            </div>
            <div>
              <label htmlFor="nombreClienteInput">Tu Nombre:</label>
              <input type="text" id="nombreClienteInput" value={nombreCliente} onChange={(e) => setNombreCliente(e.target.value)} />
            </div>
            <button type="submit" disabled={cargando}>
              {cargando ? 'Validando...' : 'Validar Pedido'}
            </button>
          </form>
        </section>
      )}
      
      {currentStep === 'ruleta' && (
        <section className="girar-ruleta-section">
          <h2>¡Es Hora de la Sorpresa!</h2>
          <p>Tu pedido ha sido validado. ¡Mucha suerte!</p>
          <Ruleta
            ref={ruletaComponentRef}
            premiosConfig={configPremiosRuleta} 
            onGiroTerminado={handleGiroVisualCompleto}
            logoUrlProp={logoEmpresaUrl}
          />
          <button onClick={handleGirarRuletaClick} disabled={cargandoRuleta}>
            {cargandoRuleta ? 'Descubriendo Premio...' : 'Girar y Descubrir'}
          </button>
        </section>
      )}

      {currentStep === 'premio' && premioGanado && (
        (() => {
          const numeroWhatsapp = '573142893994'; 
          const mensajeWhatsapp = `¡Hola! Acabo de ganar "${premioGanado.nombre_premio}" en la ruleta. ¡Me gustaría usarlo! 😊`;
          const urlWhatsapp = `https://wa.me/${numeroWhatsapp}?text=${encodeURIComponent(mensajeWhatsapp)}`;

          // --- CAMBIO 2: La URL del video ahora es dinámica ---
          let videoUrlConParametros = `https://www.youtube.com/embed/ev6QGXPr4OA?autoplay=1&rel=0`;
          if (videoEstaSilenciado) {
            videoUrlConParametros += "&mute=1";
          }

          return (
            <section className="premio-y-video-section">
              <h2>¡Gracias {nombreCliente ? `${nombreCliente.split(' ')[0]}` : ''} por Confiar en Nosotros!</h2>
              <p style={{marginTop: '-5px', marginBottom: '20px', fontStyle: 'italic', color: 'var(--color-text-secondary)', fontSize: '0.95rem'}}>
                Esperamos que disfrutes tu pedido y sabemos los tiempos de retraso que tuvimos, por eso ganas 8% extra por ello o $12.000 extra. Valido para el siguiente pedido
              </p>
              <p style={{marginBottom: '5px', fontWeight: '600', color: 'var(--color-text-primary)'}}>Tu sorpresa especial es:</p>
              <h3 className="premio-texto">{premioGanado.nombre_premio}</h3>
              
              <a href={urlWhatsapp} target="_blank" rel="noopener noreferrer" className="whatsapp-button">
                Estrenar mi descuento ✨
              </a>

              <hr style={{margin: '25px 0'}}/>
              
              {/* --- CAMBIO 3: Contenedor del video con el botón de sonido --- */}
              <div className="video-container">
                <h4>Un mensaje muy especial de nuestro equipo:</h4>
                <iframe 
                  src={videoUrlConParametros} 
                  // Usamos una 'key' única para forzar al iframe a recargarse cuando cambia la URL
                  key={videoEstaSilenciado ? 'video-silenciado' : 'video-con-sonido'}
                  title="Video de agradecimiento" 
                  frameBorder="0" 
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" 
                  referrerPolicy="strict-origin-when-cross-origin"
                  allowFullScreen>
                </iframe>
                {/* Mostramos el botón solo si el video está silenciado */}
                {videoEstaSilenciado && (
                  <button 
                    onClick={() => setVideoEstaSilenciado(false)} 
                    className="unmute-button"
                  >
                    ▶️ Activar Sonido
                  </button>
                )}
              </div>

              <button onClick={resetearFlujo} className="reset-button" style={{marginTop: '30px'}}>Validar otro pedido</button>
            </section>
          );
        })()
      )}

      {mensaje && currentStep !== 'premio' && (
        <p className={`message ${mensaje.startsWith('Error') ? 'error' : 'success'}`}>{mensaje}</p>
      )}
    </div>
  );
}

export default App;