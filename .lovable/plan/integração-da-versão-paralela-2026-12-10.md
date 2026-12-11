# Integração da versão paralela

## Escopo
- Manter os três casos, o mapa, o carro, o HUD, o diário, o áudio e o salvamento atuais.
- Adaptar menu, HUD, diário, pausa e desfechos para uma apresentação horizontal em tela cheia, com aviso em retrato nos dispositivos de toque e tentativa de tela cheia/orientação horizontal após gesto do jogador.
- Adicionar joystick à esquerda, arraste de mira à direita e botões de atirar, trocar arma e recarregar.

## Caça e simulação
- Adicionar o vampiro aos encontros livres e ao bestiário, com 7 pontos de vida, descoberta por aproximação, deslocamento rápido e impulso periódico entre 4 e 16 m.
- Adicionar a estaca de madeira na tecla 4, corpo a corpo, alcance de 3 m e recarga/cooldown de 0,55 s; água benta passa à tecla 5. Assunção: a estaca causa 1 ponto por golpe e as demais armas causam 12% de seu dano normal ao vampiro.
- Criar as quatro variações sorteadas de lobisomem, com escala, olhos, multiplicadores de vida e velocidade especificados; prata continua sendo sua fraqueza.
- Implementar giro gradual, separação, recuo, bote de ataque e movimentos próprios por criatura na simulação.

## Modelos e animação
- Substituir o lobisomem atual por um bípede articulado com juba, focinho, garras, couro, tanga e cauda animada.
- Criar o vampiro low-poly com rosto pálido, presas, olhos emissivos, casaco de gola alta e capa vinho.
- Mostrar na mão de Mercer a arma equipada, incluindo ferro, sal, prata, água benta e estaca, com poses e golpes específicos, coice, clarão e animações de corpo a corpo ligadas ao cooldown.

## Verificação
- Ampliar os testes das regras para estaca, vampiro, variações, impulso, separação e compatibilidade do salvamento.
- Executar os testes existentes, verificar a compilação e capturar a cena em paisagem, o aviso em retrato e os controles de toque.
- Registrar no roadmap apenas o que ficar concluído; sensação, desempenho e orientação em aparelhos reais serão indicados como verificação pendente de hardware.
