'''Tall floor plant: three stems of broad leaves in a banded terracotta pot.'''
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import soft

reset()
join(soft.tall_plant('p_'), 'plant_tall')
export()
