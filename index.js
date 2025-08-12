// functions/index.js

const functions = require("firebase-functions");
const admin = require("firebase-admin");

// Inicializa Firebase Admin SDK solo una vez al inicio del archivo.
admin.initializeApp();

// Obtén una referencia a tu instancia de Firestore.
const db = admin.firestore();


exports.validarParticipante = functions.https.onCall(async (request, context) => {
  // Los datos enviados por el cliente están en request.data para funciones de 2ª gen onCall
  const clientData = request.data; 

  functions.logger.info("validarParticipante INVOCADA. Objeto request.data recibido:", JSON.stringify(clientData, null, 2));

  const numeroPedido = clientData.numeroPedido;
  const nombreClienteIngresado = clientData.nombreCliente;

  // Validación básica de entrada
  if (!numeroPedido || !nombreClienteIngresado) {
    functions.logger.error("validarParticipante: Datos de entrada (clientData) incompletos o con claves incorrectas. 'clientData' es:", JSON.stringify(clientData));
    throw new functions.https.HttpsError(
        "invalid-argument",
        "El número de pedido y el nombre del cliente son obligatorios.",
    );
  }

  functions.logger.info(
      `validarParticipante: Intentando validar Pedido #${numeroPedido}, Cliente: ${nombreClienteIngresado}`,
  );

  try {
    const pedidoDocRef = db.collection("pedidos_elegibles").doc(numeroPedido);
    const pedidoDoc = await pedidoDocRef.get();

    if (!pedidoDoc.exists) {
      functions.logger.warn(`validarParticipante: Pedido no encontrado: ${numeroPedido}`);
      return {success: false, error: "Pedido no encontrado."};
    }

    const pedidoData = pedidoDoc.data();
    functions.logger.debug("validarParticipante: Datos del pedido encontrado:", pedidoData);

    if (pedidoData.estado_pago !== "PAGADO") {
      functions.logger.warn(
          `validarParticipante: Pedido ${numeroPedido} no está pagado. Estado: ${pedidoData.estado_pago}`,
      );
      return {
        success: false,
        error: "Este pedido aún no ha sido marcado como pagado.",
      };
    }

    // Normalizar nombres para comparación insensible a mayúsculas/minúsculas y espacios
    const nombreClienteGuardado = pedidoData.nombre_cliente.trim().toLowerCase();
    const nombreClienteInputNormalizado = nombreClienteIngresado.trim().toLowerCase();

    if (!nombreClienteGuardado.includes(nombreClienteInputNormalizado)) {
      functions.logger.warn(
          `validarParticipante: Nombre no coincide para pedido ${numeroPedido}. Guardado: '${nombreClienteGuardado}', Ingresado: '${nombreClienteInputNormalizado}'`,
      );
      return {
        success: false,
        error: "El nombre del cliente no coincide con nuestros registros para este pedido.",
      };
    }

    if (pedidoData.ruleta_participo === true) {
      functions.logger.warn(`validarParticipante: Pedido ${numeroPedido} ya participó en la ruleta.`);
      return {success: false, error: "Este pedido ya ha participado en la ruleta."};
    }

    functions.logger.info(`validarParticipante: Validación exitosa para pedido ${numeroPedido}`);
    return {success: true, message: "¡Validación exitosa! Listo para la ruleta."};
  } catch (error) {
    functions.logger.error("validarParticipante: Error en el bloque catch:", error);
    throw new functions.https.HttpsError(
        "internal",
        "Ocurrió un error interno al validar tu información. Por favor, inténtalo de nuevo.",
    );
  }
});


/**
 * Simula el giro de la ruleta, selecciona un premio y actualiza el pedido.
 * Recibe: { numeroPedido: string } (en request.data)
 * Devuelve: { success: true, premio: objetoDelPremio } o { success: false, error: string, premio?: string }
 */
exports.girarRuleta = functions.https.onCall(async (request, context) => {
  const clientData = request.data;
  const numeroPedido = clientData.numeroPedido;

  functions.logger.info(`girarRuleta: Invocada para pedido: ${numeroPedido}`);

  if (!numeroPedido) {
    functions.logger.error("girarRuleta: Número de pedido no proporcionado.", clientData);
    throw new functions.https.HttpsError(
        "invalid-argument",
        "Se requiere el número de pedido.",
    );
  }

  const pedidoDocRef = db.collection("pedidos_elegibles").doc(numeroPedido);

  try {
    // Usamos una transacción para asegurar la atomicidad de la lectura y escritura
    const premioSeleccionadoEnTransaccion = await db.runTransaction(async (transaction) => {
      const pedidoDoc = await transaction.get(pedidoDocRef);

      if (!pedidoDoc.exists) {
        functions.logger.error(`girarRuleta: Pedido ${numeroPedido} no encontrado dentro de la transacción.`);
        // Lanzar un error dentro de la transacción la abortará.
        // El cliente recibirá un error genérico a menos que lo manejemos específicamente.
        throw new Error("PEDIDO_NO_ENCONTRADO_TRANSACCION"); 
      }

      const pedidoData = pedidoDoc.data();

      if (pedidoData.ruleta_participo === true) {
        functions.logger.warn(`girarRuleta: Pedido ${numeroPedido} ya participó (detectado en transacción). Premio original: ${pedidoData.ruleta_premio_obtenido}`);
        // Devolvemos un objeto especial para indicar que ya participó, la transacción no hará escrituras.
        return {
          _yaParticipoError: true, // Bandera interna para el manejo post-transacción
          premioOriginal: pedidoData.ruleta_premio_obtenido || "No se registró premio anterior.",
          mensaje: "Este pedido ya participó en la ruleta."
        };
      }

      const premiosSnapshot = await db.collection("premios_ruleta_config").where("activo", "==", true).get();
      if (premiosSnapshot.empty) {
        functions.logger.error("girarRuleta: No se encontraron premios activos en la configuración.");
        throw new Error("NO_HAY_PREMIOS_CONFIGURADOS");
      }

      const premios = [];
      premiosSnapshot.forEach(doc => {
        premios.push({ id: doc.id, ...doc.data() });
      });

      let randomNumber = Math.random();
      let premioGanado = null;
      let cumulativeProbability = 0;

      for (const premio of premios) {
        cumulativeProbability += premio.probabilidad;
        if (randomNumber <= cumulativeProbability) {
          premioGanado = premio;
          break;
        }
      }

      if (!premioGanado) {
        functions.logger.warn("girarRuleta: No se seleccionó premio por probabilidad (suma incorrecta?), usando el primero como fallback.");
        premioGanado = premios[0]; 
      }
      
      functions.logger.info(`girarRuleta: Pedido ${numeroPedido} ganó: ${premioGanado.nombre_premio}`);

      const updateData = {
        ruleta_participo: true,
        ruleta_premio_obtenido: premioGanado.nombre_premio,
        ruleta_fecha_participacion: admin.firestore.FieldValue.serverTimestamp(),
        // ruleta_codigo_descuento: "CODIGO_XXX", // Añadir lógica si es necesario
      };
      transaction.update(pedidoDocRef, updateData);

      return premioGanado; // La transacción devuelve el premio ganado
    });

    // Manejo del resultado de la transacción
    if (premioSeleccionadoEnTransaccion._yaParticipoError) {
        // El pedido ya había participado
        return { 
            success: false, 
            error: premioSeleccionadoEnTransaccion.mensaje, 
            premio: premioSeleccionadoEnTransaccion.premioOriginal 
        };
    }

    // Si llegamos aquí, la transacción fue exitosa y se seleccionó un nuevo premio.
    return { success: true, premio: premioSeleccionadoEnTransaccion };

  } catch (error) {
    functions.logger.error(`girarRuleta: Error en el bloque catch principal para pedido ${numeroPedido}:`, error);
    
    // Si lanzamos errores específicos en la transacción, los podemos manejar aquí
    if (error.message === "PEDIDO_NO_ENCONTRADO_TRANSACCION") {
        throw new functions.https.HttpsError("not-found", "Pedido no encontrado al intentar girar la ruleta.");
    }
    if (error.message === "NO_HAY_PREMIOS_CONFIGURADOS") {
        throw new functions.https.HttpsError("internal", "No hay premios disponibles en este momento.");
    }

    // Para otros errores HttpsError que hayamos lanzado o errores inesperados
    if (error.code && error.message && error.name === 'FirebaseFunctionsError') { 
        throw error; // Re-lanzar HttpsError
    }

    throw new functions.https.HttpsError(
        "internal",
        "Ocurrió un error al procesar el giro de la ruleta.",
    );
  }
});