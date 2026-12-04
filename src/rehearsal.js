/**
 * Set by test and demo runs. While on, nothing asks for administrator rights, empties the
 * Recycle Bin, installs or removes software on this computer.
 */
export const rehearsing = () => process.env.NITIDO_ENSAIO === '1';
