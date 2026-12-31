/** Módulo: data/seed.js */

export const seed={
 machines:[],
 pm:[],
 workOrders:[],
 events:[],
 cards:[],
 chassis:[],
 predictive:[],
 parts:[],
 keywords:['Estática','Resistencia de la selladora','Sello de fondo','Rodillo','Balero','Pirómetro','Cuchilla','Cabezal'],
 negligencia:[],
 history:[],
 meal:mealVacio()
};

/**
 * Rol de comidas y plantilla sin personas: los nombres no van en el código.
 * nextId sigue en 20 para que una persona nueva no repita el número (1 a 19) de las que ya existen en la nube.
 */
export function mealVacio(){
 return {employees:[],historial:[],config:{numSemana:1,nextId:20},semanaActual:[]};
}
