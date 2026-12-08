-- F1-11 / BR-006: rol de plataforma para el Comite de Etica.
--
-- El Comite de Etica revisa la aprobacion de etica de los proyectos que
-- involucran seres humanos, animales o datos sensibles. No emite el
-- dictamen cientifico del Comite de Evaluacion ni aprueba el informe final.
--
-- PostgreSQL 12+ permite agregar un valor de enum dentro de una transaccion
-- siempre que no se use en la misma transaccion; aqui solo se declara.

ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'ETHICS_COMMITTEE';
